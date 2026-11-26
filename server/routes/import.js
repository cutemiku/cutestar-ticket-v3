const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const { parse: parseCsv } = require('csv-parse/sync');
const iconv = require('iconv-lite');
const db = require('../db');
const { requireAuth } = require('../auth');
const { asyncHandler, HttpError, parseIntSafe } = require('../utils');
const { padSeq } = require('./tickets');

const router = express.Router();
router.use(requireAuth('admin'));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

// 预览数据暂存（30 分钟过期）
const pendingImports = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pendingImports) if (now - v.createdAt > 30 * 60 * 1000) pendingImports.delete(k);
}, 60000).unref();

// 解码文件内容：UTF-8（含 BOM）优先，出现乱码则按 GBK 重试
function decodeBuffer(buf) {
  let text = buf.toString('utf8');
  if (text.includes('\uFFFD')) {
    text = iconv.decode(buf, 'gbk');
  }
  return text.replace(/^\uFEFF/, '');
}

// 解析 SQL dump 中的 INSERT 语句（兼容 phpMyAdmin 导出）
function parseSqlDump(text) {
  // 尝试从 CREATE TABLE 提取列顺序
  let columns = null;
  const createMatch = text.match(/CREATE TABLE[^`]*`?tickets`?\s*\(([\s\S]*?)\)\s*ENGINE/i);
  if (createMatch) {
    columns = [];
    for (const line of createMatch[1].split('\n')) {
      const m = line.trim().match(/^`([^`]+)`/);
      if (m) columns.push(m[1]);
    }
  }
  const rows = [];
  const insertRe = /INSERT INTO\s+`?tickets`?\s*(\(([^)]*)\))?\s*VALUES\s*/gi;
  let m;
  while ((m = insertRe.exec(text)) !== null) {
    let cols = columns;
    if (m[2]) {
      cols = m[2].split(',').map((s) => s.trim().replace(/^`|`$/g, ''));
    }
    if (!cols) throw new HttpError(400, '无法识别 SQL 中的列名，请改用 CSV 导出');
    // 从 VALUES 之后逐个解析元组
    let i = insertRe.lastIndex;
    while (i < text.length) {
      while (i < text.length && /[\s,;]/.test(text[i])) i++;
      if (text[i] !== '(') break;
      i++;
      const values = [];
      let cur = '';
      let inStr = false;
      let done = false;
      while (i < text.length && !done) {
        const ch = text[i];
        if (inStr) {
          if (ch === '\\') { cur += text[i + 1] || ''; i += 2; continue; }
          if (ch === "'") {
            if (text[i + 1] === "'") { cur += "'"; i += 2; continue; }
            inStr = false; i++; continue;
          }
          cur += ch; i++; continue;
        }
        if (ch === "'") { inStr = true; i++; continue; }
        if (ch === ',') { values.push(cur.trim()); cur = ''; i++; continue; }
        if (ch === ')') { values.push(cur.trim()); done = true; i++; continue; }
        cur += ch; i++;
      }
      if (!done) break;
      const row = {};
      cols.forEach((c, idx) => {
        let v = values[idx];
        if (v === undefined) v = null;
        else if (/^NULL$/i.test(v)) v = null;
        row[c] = v;
      });
      rows.push(row);
      insertRe.lastIndex = i;
    }
  }
  if (!rows.length) throw new HttpError(400, '未在 SQL 文件中找到 tickets 表的 INSERT 数据');
  const allCols = Object.keys(rows[0]);
  return { columns: allCols, rows: rows.map((r) => allCols.map((c) => r[c])) };
}

const HEADER_ALIASES = {
  data: ['ticket_data', 'data', '二维码数据', '票数据'],
  number: ['ticket_number', 'number', '票号'],
  name: ['ticket_name', 'name', '票种', '票种名称', '类型'],
  state: ['ticket_state', 'state', '状态'],
  entry_time: ['entry_time', '入场时间'],
  coser_name: ['coser_name', 'cn', '圈名'],
  prefix: ['ticket_type', 'prefix', '前缀'],
  legacy_id: ['id'],
};

function detectMapping(columns) {
  const mapping = {};
  const lower = columns.map((c) => String(c).trim().toLowerCase());
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = lower.findIndex((c) => aliases.includes(c));
    if (idx >= 0) mapping[field] = idx;
  }
  return mapping;
}

// 整行所有列均为空/空白视为空行（Excel/旧系统导出常带尾随逗号行或空白行，
// csv-parse 的 skip_empty_lines 只跳过完全空行，跳不过 ",,,," 这类行）
function isBlankRow(row) {
  return !row.some((c) => String(c ?? '').trim() !== '');
}

// ===== 预览 =====
router.post('/preview', upload.single('file'), asyncHandler(async (req, res) => {
  let text;
  if (req.file) text = decodeBuffer(req.file.buffer);
  else if (req.body && req.body.text) text = String(req.body.text).replace(/^\uFEFF/, '');
  else throw new HttpError(400, '请上传文件或粘贴文本');

  let columns, rows, format;
  if (/INSERT\s+INTO/i.test(text)) {
    ({ columns, rows } = parseSqlDump(text));
    format = 'sql';
  } else {
    const records = parseCsv(text, { relax_column_count: true, skip_empty_lines: true, bom: true });
    if (!records.length) throw new HttpError(400, '文件为空');
    columns = records[0].map((c) => String(c).trim());
    rows = records.slice(1).filter((r) => !isBlankRow(r));
    format = 'csv';
    // 无表头的纯票数据列表（每行一个二维码内容）
    if (!columns.some((c) => HEADER_ALIASES.data.includes(c.toLowerCase())) && columns.length === 1) {
      rows = records.filter((r) => !isBlankRow(r));
      columns = ['ticket_data'];
    }
  }
  if (!rows.length) throw new HttpError(400, '没有可导入的数据行');
  if (rows.length > 50000) throw new HttpError(400, '单次导入最多 50000 行');

  const mapping = detectMapping(columns);
  if (mapping.data === undefined) throw new HttpError(400, '未找到票数据列（ticket_data），请检查文件格式');

  // 统计票种与状态分布
  const nameStats = new Map();
  const stateCounts = { 0: 0, 1: 0, 2: 0, 3: 0, unknown: 0 };
  for (const row of rows) {
    const name = mapping.name !== undefined ? String(row[mapping.name] ?? '').trim() : '';
    const prefix = mapping.prefix !== undefined ? String(row[mapping.prefix] ?? '').trim().toUpperCase() : '';
    if (name) {
      if (!nameStats.has(name)) nameStats.set(name, { name, prefix, count: 0 });
      nameStats.get(name).count++;
    }
    if (mapping.state !== undefined) {
      const s = parseInt(row[mapping.state], 10);
      if ([0, 1, 2, 3].includes(s)) stateCounts[s]++;
      else stateCounts.unknown++;
    }
  }

  const importId = crypto.randomBytes(12).toString('hex');
  pendingImports.set(importId, { columns, rows, createdAt: Date.now() });
  res.json({
    import_id: importId,
    format,
    columns,
    total: rows.length,
    sample: rows.slice(0, 20),
    mapping,
    distinct_names: [...nameStats.values()],
    state_counts: stateCounts,
  });
}));

// ===== 提交导入 =====
router.post('/commit', asyncHandler(async (req, res) => {
  const { import_id, event_id, mapping: mappingOverride, type_map, default_state, skip_duplicates } = req.body || {};
  const pending = pendingImports.get(import_id);
  if (!pending) throw new HttpError(400, '导入会话已过期，请重新上传预览');
  const event = await db.one('SELECT * FROM events WHERE id = ?', [event_id]);
  if (!event) throw new HttpError(404, '活动不存在');
  if (event.status === 'archived') throw new HttpError(400, '不能向已归档活动导入门票');

  const mapping = { ...detectMapping(pending.columns), ...(mappingOverride || {}) };
  if (mapping.data === undefined) throw new HttpError(400, '必须指定票数据列');

  // 票种映射：name -> 已有票种 id 或新建
  const existingTypes = await db.query('SELECT * FROM ticket_types WHERE event_id = ?', [event.id]);
  const typeByName = new Map();
  const createdTypes = [];
  for (const item of type_map || []) {
    if (item.type_id) {
      const t = existingTypes.find((x) => x.id === Number(item.type_id));
      if (!t) throw new HttpError(400, `票种不存在: ${item.type_id}`);
      typeByName.set(item.name, t);
    } else {
      const name = String(item.name || '').trim().slice(0, 50);
      if (!name) continue;
      // 同名票种已存在时直接复用（重复导入友好）
      const sameName = existingTypes.find((x) => x.name === name);
      if (sameName) { typeByName.set(name, sameName); continue; }
      let prefix = String(item.prefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!prefix) prefix = 'T' + (existingTypes.length + createdTypes.length + 1);
      // 前缀冲突时自动加数字后缀
      const used = new Set([...existingTypes, ...createdTypes].map((t) => t.prefix));
      let base = prefix, k = 2;
      while (used.has(prefix)) prefix = (base.slice(0, 6) + k++).slice(0, 8);
      const result = await db.execute(
        'INSERT INTO ticket_types (event_id, name, prefix) VALUES (?, ?, ?)',
        [event.id, name, prefix]
      );
      const t = { id: result.insertId, name, prefix };
      createdTypes.push(t);
      typeByName.set(name, t);
    }
  }
  // 未提供映射的票种名自动建种
  let fallbackType = existingTypes[0] || createdTypes[0] || null;

  const keepState = !default_state || default_state === 'keep';
  const forcedState = [0, 1, 2, 3].includes(Number(default_state)) ? Number(default_state) : 3;
  const skipDup = skip_duplicates !== false;

  const existingData = new Set(
    (await db.query('SELECT ticket_data FROM tickets WHERE event_id = ?', [event.id])).map((r) => r.ticket_data)
  );
  const seqByType = new Map();
  const nextSeq = async (type) => {
    if (!seqByType.has(type.id)) {
      const rows = await db.query('SELECT ticket_number FROM tickets WHERE type_id = ?', [type.id]);
      let max = 0;
      for (const r of rows) {
        const m = String(r.ticket_number).match(/(\d+)\s*$/);
        if (m) max = Math.max(max, parseInt(m[1], 10));
      }
      seqByType.set(type.id, max);
    }
    const v = seqByType.get(type.id) + 1;
    seqByType.set(type.id, v);
    return v;
  };

  let imported = 0, skippedDuplicate = 0, skippedInvalid = 0;
  const buffer = [];
  const flush = async (conn) => {
    if (!buffer.length) return;
    const placeholders = buffer.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    await conn.query(
      `INSERT INTO tickets (event_id, type_id, ticket_number, ticket_data, state, coser_name, entry_time, source, note, legacy_id) VALUES ${placeholders}`,
      buffer.flat()
    );
    buffer.length = 0;
  };

  await db.transaction(async (conn) => {
    for (const row of pending.rows) {
      const data = String(row[mapping.data] ?? '').trim();
      if (!data || data.length > 255) { skippedInvalid++; continue; }
      if (existingData.has(data)) {
        if (skipDup) { skippedDuplicate++; continue; }
        skippedInvalid++;
        continue;
      }
      existingData.add(data);

      const name = mapping.name !== undefined ? String(row[mapping.name] ?? '').trim() : '';
      let type = typeByName.get(name) || fallbackType;
      if (!type) {
        // 完全没有票种信息时创建一个默认票种
        const result = await conn.execute('INSERT INTO ticket_types (event_id, name, prefix) VALUES (?, ?, ?)', [event.id, '导入票种', 'IM']);
        type = { id: result.insertId, name: '导入票种', prefix: 'IM' };
        createdTypes.push(type);
        typeByName.set(name, type);
        fallbackType = type;
      }

      let number = mapping.number !== undefined ? String(row[mapping.number] ?? '').trim() : '';
      if (!number) number = type.prefix + padSeq(await nextSeq(type));

      let state = forcedState;
      if (keepState && mapping.state !== undefined) {
        const s = parseInt(row[mapping.state], 10);
        if ([0, 1, 2, 3].includes(s)) state = s;
      }

      let entryTime = null;
      if (state === 1 && mapping.entry_time !== undefined) {
        const v = String(row[mapping.entry_time] ?? '').trim();
        if (v && v.toUpperCase() !== 'NULL' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(v)) {
          entryTime = v.replace('T', ' ').slice(0, 19);
        }
      }
      if (state === 1 && !entryTime) entryTime = new Date().toISOString().slice(0, 19).replace('T', ' ');

      let cn = null;
      if (mapping.coser_name !== undefined) {
        const v = String(row[mapping.coser_name] ?? '').trim();
        if (v && v.toUpperCase() !== 'NULL') cn = v.slice(0, 64);
      }

      const legacyId = mapping.legacy_id !== undefined ? parseIntSafe(row[mapping.legacy_id], null) : null;

      buffer.push([event.id, type.id, number.slice(0, 32), data, state, cn, entryTime, 'imported', '', legacyId]);
      imported++;
      if (buffer.length >= 500) await flush(conn);
    }
    await flush(conn);
  });

  pendingImports.delete(import_id);
  res.json({ imported, skipped_duplicate: skippedDuplicate, skipped_invalid: skippedInvalid, types_created: createdTypes.length });
}));

module.exports = router;