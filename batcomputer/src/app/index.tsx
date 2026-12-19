import { Redirect } from 'expo-router';

import { getToken } from '../auth';
import { storedAthlete } from '../storage';

export default function Index() {
  return <Redirect href={getToken() && storedAthlete() ? '/today' : '/login'} />;
}
