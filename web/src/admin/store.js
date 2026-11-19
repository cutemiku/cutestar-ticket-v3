import { reactive } from 'vue';
import { api, cachedUser } from '../shared/api';

export const store = reactive({
  user: cachedUser(),
  events: [],
  eventId: Number(localStorage.getItem('nova_event')) || null,
  ticketRequestsRevision: 0,
});

export async function loadEvents() {
  const data = await api('/events');
  store.events = data.rows;
  if (!store.eventId || !store.events.some((e) => e.id === store.eventId)) {
    const active = store.events.find((e) => e.status === 'active');
    store.eventId = active ? active.id : (store.events[0]?.id ?? null);
  }
  if (store.eventId) localStorage.setItem('nova_event', String(store.eventId));
}

export function setEvent(id) {
  store.eventId = id;
  localStorage.setItem('nova_event', String(id));
}

export function currentEvent() {
  return store.events.find((e) => e.id === store.eventId) || null;
}