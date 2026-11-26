// Who is using the app. Local-only today: one device user, always signed in.
// A cloud move adds a 'cloud' user from a sign-in provider without changing services.

export type UserKind = 'local' | 'cloud';

export type User = {
  id: string;
  kind: UserKind;
  displayName: string | null;
};
