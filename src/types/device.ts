// Types shared by device repositories (camera, SMS inbox, haptics).

/** `unavailable`: the platform cannot do it at all (SMS on web, iOS and Expo Go). */
export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export type ImpactLevel = 'light' | 'medium' | 'heavy';
export type NotifyKind = 'success' | 'warning' | 'error';
