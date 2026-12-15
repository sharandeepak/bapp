// App entry. The background task is defined first: a background wake starts JS with no screen,
// and expo-task-manager only runs tasks defined while the bundle loads. Then the router.
import './src/providers/background-task';
import 'expo-router/entry';
