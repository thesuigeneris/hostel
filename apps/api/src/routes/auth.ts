import {
  changePasswordSchema,
  deleteAccountSchema,
  demoLoginSchema,
  handoffRedeemSchema,
  loginSchema,
  registerSchema,
  requestOtpSchema,
  updateMeSchema,
  verifyEmailSchema,
  verifyOtpSchema,
} from '@hostels/shared';
import { Hono } from 'hono';
import { parseBody } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import {
  authMethods,
  changePassword,
  createHandoff,
  deleteSession,
  demoLogin,
  loginWithPassword,
  redeemHandoff,
  register,
  requestOtp,
  updateMe,
  verifyOtp,
} from '../services/auth';
import { sendEmailCode, verifyEmailCode } from '../services/email-proof';
import { deleteMyAccount, deletionStatus, exportMyData } from '../services/privacy';
import { myTeamRows } from '../services/access';

export const authRoutes = new Hono<AppEnv>()
  .get('/auth/methods', async (c) => c.json(await authMethods()))
  .post('/auth/register', async (c) => c.json(await register(await parseBody(c, registerSchema)), 201))
  .post('/auth/login', async (c) => c.json(await loginWithPassword(await parseBody(c, loginSchema))))
  .post('/auth/demo', async (c) => {
    const { phone } = await parseBody(c, demoLoginSchema);
    return c.json(await demoLogin(phone));
  })
  .post('/me/password', requireAuth(), async (c) => {
    const input = await parseBody(c, changePasswordSchema);
    return c.json(await changePassword(c.get('user'), c.get('token'), input));
  })
  // Data rights (DPDP Act 2023): a copy of my data, and deleting my account.
  .get('/me/export', requireAuth(), async (c) => {
    c.header('Content-Disposition', 'attachment; filename="hostels-my-data.json"');
    c.header('Cache-Control', 'no-store');
    return c.json(await exportMyData(c.get('user')));
  })
  .get('/me/deletion', requireAuth(), async (c) => c.json(await deletionStatus(c.get('user'))))
  .post('/me/delete', requireAuth(), async (c) => c.json(await deleteMyAccount(c.get('user'), await parseBody(c, deleteAccountSchema))))
  .post('/auth/otp', async (c) => {
    const { phone } = await parseBody(c, requestOtpSchema);
    return c.json(await requestOtp(phone));
  })
  .post('/auth/verify', async (c) => {
    const input = await parseBody(c, verifyOtpSchema);
    return c.json(await verifyOtp(input));
  })
  .post('/auth/logout', requireAuth(), async (c) => {
    await deleteSession(c.get('token'));
    return c.json({ ok: true as const });
  })
  .post('/auth/handoff', requireAuth(), async (c) => c.json(await createHandoff(c.get('user').id), 201))
  .post('/auth/handoff/redeem', async (c) => {
    const { code } = await parseBody(c, handoffRedeemSchema);
    return c.json(await redeemHandoff(code));
  })
  // `teamHostels`: hostels this person helps run (PRP-23), so the apps can show the way in.
  .get('/me', requireAuth(), async (c) => c.json({ ...c.get('user'), teamHostels: (await myTeamRows(c.get('user'))).length }))
  .patch('/me', requireAuth(), async (c) => c.json(await updateMe(c.get('user'), await parseBody(c, updateMeSchema))))
  // Proving the email address, so notification mail can go to it.
  .post('/me/email/code', requireAuth(), async (c) => c.json(await sendEmailCode(c.get('user'))))
  .post('/me/email/verify', requireAuth(), async (c) => c.json(await verifyEmailCode(c.get('user'), (await parseBody(c, verifyEmailSchema)).code)));
