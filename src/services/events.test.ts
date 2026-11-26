import { type AppEvent, AppEvents } from './events';

describe('AppEvents', () => {
  it.each<{ case: string; unsubscribeFirst: boolean; expected: AppEvent[] }>([
    { case: 'subscriber hears every event in order', unsubscribeFirst: false, expected: [{ type: 'wallets-changed' }, { type: 'review-changed' }] },
    { case: 'unsubscribed listener hears nothing', unsubscribeFirst: true, expected: [] },
  ])('$case', ({ unsubscribeFirst, expected }) => {
    const events = new AppEvents();
    const heard: AppEvent[] = [];
    const unsubscribe = events.subscribe((e) => heard.push(e));
    if (unsubscribeFirst) unsubscribe();
    events.emit({ type: 'wallets-changed' });
    events.emit({ type: 'review-changed' });
    expect(heard).toEqual(expected);
  });
});
