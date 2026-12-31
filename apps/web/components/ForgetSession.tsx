'use client';

import { useEffect } from 'react';
import { forgetRefusedSessionAction } from '@/app/login/actions';

/** Asks the server once to delete a session cookie the API refused, so later pages stop sending it. */
export function ForgetSession() {
  useEffect(() => {
    void forgetRefusedSessionAction();
  }, []);
  return null;
}
