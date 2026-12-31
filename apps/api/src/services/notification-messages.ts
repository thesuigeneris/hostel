import {
  dateLabel,
  OVERDUE_BILLS_TO_END_PLAN,
  OWNER_DOWNGRADE_DAYS,
  OWNER_PLANS,
  type OwnerPlanTier,
  type PaymentExceptionReason,
  type PaymentMode,
  RENT_NOTICE_DAYS,
  refundMessage,
  rupees,
} from '@hostels/shared';
import { env } from '../lib/env';

// The words of every email and text message. Plain and factual: amounts in rupees, dates as IST calendar days, and no
// link that grants anything (the one link is the public account page, which asks the reader to sign in).

/** What one event says: an email (subject and text) and a text message, whose values fill its DLT template in order. */
export type Message = { subject: string; text: string; smsVars: string[]; smsText: string };

/** DLT template values are short (30 characters is the usual limit for a variable). */
const smsValue = (v: string) => (v.length > 30 ? `${v.slice(0, 29)}…` : v);

const greeting = (name: string) => (name.trim() ? `Hi ${name.trim().split(/\s+/)[0]},` : 'Hi,');

function email(name: string, paragraphs: string[], optional: boolean) {
  const footer = optional
    ? 'This is an automatic message from Hostels. You can turn off bill reminders by email or text on your account page.'
    : 'This is an automatic message from Hostels about your plan. It is sent even if you turned off bill reminders, because it changes what you pay or where you stay.';
  return [greeting(name), '', ...paragraphs.flatMap((p) => [p, '']), `Your account: ${env.webUrl}/account`, '', footer].join('\n');
}

const sms = (vars: string[], text: string) => ({ smsVars: vars.map(smsValue), smsText: `Hostels: ${text}` });

export type BillFacts = { name: string; hostelName: string; totalAmount: number; periodStart: string; periodEnd: string; dueDate: string };

export function billIssued(b: BillFacts): Message {
  return {
    subject: `Your bill of ${rupees(b.totalAmount)} is due on ${dateLabel(b.dueDate)}`,
    text: email(
      b.name,
      [
        `Your bill at ${b.hostelName} for ${dateLabel(b.periodStart)} to ${dateLabel(b.periodEnd)} is ready: ${rupees(b.totalAmount)}.`,
        `It is due on ${dateLabel(b.dueDate)}. You can pay it in the Hostels app or on the website.`,
      ],
      true,
    ),
    ...sms(
      [rupees(b.totalAmount), b.hostelName, dateLabel(b.dueDate)],
      `your bill of ${rupees(b.totalAmount)} at ${b.hostelName} is due on ${dateLabel(b.dueDate)}. Pay it in the Hostels app.`,
    ),
  };
}

export function billOverdue(b: BillFacts): Message {
  return {
    subject: `Your bill of ${rupees(b.totalAmount)} due ${dateLabel(b.dueDate)} is overdue`,
    text: email(
      b.name,
      [
        `Your bill of ${rupees(b.totalAmount)} at ${b.hostelName}, for ${dateLabel(b.periodStart)} to ${dateLabel(b.periodEnd)}, was due on ${dateLabel(b.dueDate)} and is still unpaid, so it now shows as overdue.`,
        `Please pay it in the Hostels app or on the website. Once ${OVERDUE_BILLS_TO_END_PLAN} monthly bills are overdue, the hostel may end your plan.`,
      ],
      true,
    ),
    ...sms(
      [rupees(b.totalAmount), dateLabel(b.dueDate), b.hostelName],
      `your bill of ${rupees(b.totalAmount)} due ${dateLabel(b.dueDate)} at ${b.hostelName} is overdue. Please pay it in the Hostels app.`,
    ),
  };
}

export type RiseFacts = {
  name: string;
  hostelName: string;
  was: number;
  rent: number;
  from: string;
  /** `this`: the room they are in; `new`: the room they are booked to move into; `if_staying`: theirs, only if that move falls through. */
  room: 'this' | 'new' | 'if_staying';
  move?: { moveDate: string; toHostelName: string };
};

export function rentRise(r: RiseFacts): Message {
  const tail = 'You can see this under your stay in the app, and change or cancel your plan there before then if you wish.';
  const notice = `Residents get at least ${RENT_NOTICE_DAYS} days' notice of a rise`;
  const smsPart = sms(
    [r.hostelName, rupees(r.was), rupees(r.rent), dateLabel(r.from)],
    `rent for your room at ${r.hostelName} goes from ${rupees(r.was)} to ${rupees(r.rent)} a month from your bill of ${dateLabel(r.from)}.`,
  );
  if (r.room === 'if_staying') {
    const move = r.move ? `your move to ${r.move.toHostelName} on ${dateLabel(r.move.moveDate)}` : 'your booked move';
    return {
      subject: `Rent notice: if you stay at ${r.hostelName}, your rent goes up to ${rupees(r.rent)} from ${dateLabel(r.from)}`,
      text: email(
        r.name,
        [
          `${r.hostelName} has raised the rent for your present room from ${rupees(r.was)} to ${rupees(r.rent)} a month.`,
          `This reaches you only if you stay: if ${move} goes ahead, nothing changes for you. If it does not, the new rent is on your bill from ${dateLabel(r.from)}.`,
          tail,
        ],
        false,
      ),
      ...smsPart,
    };
  }
  const where = r.room === 'new' ? 'the room you are moving into' : 'your room';
  const until = r.room === 'new' ? `the ${rupees(r.was)} you agreed holds until then` : `you keep paying ${rupees(r.was)} until then`;
  return {
    subject: `Rent notice: your rent at ${r.hostelName} goes up to ${rupees(r.rent)} from ${dateLabel(r.from)}`,
    text: email(
      r.name,
      [
        `${r.hostelName} has raised the rent for ${where} from ${rupees(r.was)} to ${rupees(r.rent)} a month.`,
        `${notice}, so ${until}. The new rent is on your bill from ${dateLabel(r.from)}.`,
        tail,
      ],
      false,
    ),
    ...smsPart,
  };
}

export function planEndedUnpaid(p: { name: string; hostelName: string; lastDay: string; overdueBills: number; overdueAmount: number }): Message {
  const bills = `${p.overdueBills} ${p.overdueBills === 1 ? 'bill' : 'bills'}`;
  return {
    subject: `Your plan at ${p.hostelName} ends on ${dateLabel(p.lastDay)} for unpaid bills`,
    text: email(
      p.name,
      [
        `${p.hostelName} has ended your plan because ${bills} (${rupees(p.overdueAmount)} in all) are overdue. Your last day there is ${dateLabel(p.lastDay)}.`,
        `To keep your plan, pay what is overdue by ${dateLabel(p.lastDay)}; it then goes on as before. What is owed stays owed either way.`,
      ],
      false,
    ),
    ...sms(
      [p.hostelName, dateLabel(p.lastDay), rupees(p.overdueAmount)],
      `your plan at ${p.hostelName} ends on ${dateLabel(p.lastDay)} for unpaid bills. Pay ${rupees(p.overdueAmount)} overdue by then to keep it.`,
    ),
  };
}

export function moveCancelled(m: { name: string; toHostelName: string; moveDate: string; reason: string }): Message {
  return {
    subject: `Your move to ${m.toHostelName} on ${dateLabel(m.moveDate)} was cancelled`,
    text: email(
      m.name,
      [
        `We cancelled your move to ${m.toHostelName}, planned for ${dateLabel(m.moveDate)}, because ${m.reason}.`,
        'You stay where you are and are never charged extra for it. If you already paid the new room, anything paid above your present room is owed back to you.',
      ],
      false,
    ),
    ...sms(
      [m.toHostelName, dateLabel(m.moveDate)],
      `your move to ${m.toHostelName} on ${dateLabel(m.moveDate)} was cancelled. You stay where you are; see the app for why.`,
    ),
  };
}

export function refundDue(r: { name: string; amount: number; reason: PaymentExceptionReason; paymentMode: Exclude<PaymentMode, 'waived'> }): Message {
  return {
    subject: `${rupees(r.amount)} is owed back to you`,
    text: email(r.name, [refundMessage({ amount: r.amount, reason: r.reason, status: 'refund_due', refundedAt: null, paymentMode: r.paymentMode })], false),
    ...sms([rupees(r.amount)], `${rupees(r.amount)} you paid could not be used and will be refunded to the account you paid from. See the app for details.`),
  };
}

export type OwnerBillFacts = {
  name: string;
  hostelName: string;
  hostelId: string;
  plan: OwnerPlanTier;
  amount: number;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
};

const ownerPlanPage = (hostelId: string) => `Pay it on the website: ${env.webUrl}/owner/hostels/${hostelId}/plan`;

/** An owner's own platform bill was made. A bill reminder, so it says how to turn reminders off. */
export function ownerBillIssued(b: OwnerBillFacts): Message {
  const plan = OWNER_PLANS[b.plan].label;
  return {
    subject: `Your Hostels ${plan} bill of ${rupees(b.amount)} for ${b.hostelName} is due on ${dateLabel(b.dueDate)}`,
    text: email(
      b.name,
      [
        `Your Hostels ${plan} plan bill for ${b.hostelName}, for ${dateLabel(b.periodStart)} to ${dateLabel(b.periodEnd)}, is ready: ${rupees(b.amount)}.`,
        `It is due on ${dateLabel(b.dueDate)}. ${ownerPlanPage(b.hostelId)}`,
      ],
      true,
    ),
    ...sms(
      [rupees(b.amount), b.hostelName, dateLabel(b.dueDate)],
      `your plan bill of ${rupees(b.amount)} for ${b.hostelName} is due on ${dateLabel(b.dueDate)}. Pay it on the Hostels website.`,
    ),
  };
}

export function ownerBillOverdue(b: OwnerBillFacts): Message {
  const plan = OWNER_PLANS[b.plan].label;
  return {
    subject: `Your Hostels ${plan} bill of ${rupees(b.amount)} for ${b.hostelName} is overdue`,
    text: email(
      b.name,
      [
        `Your Hostels ${plan} plan bill of ${rupees(b.amount)} for ${b.hostelName}, for ${dateLabel(b.periodStart)} to ${dateLabel(b.periodEnd)}, was due on ${dateLabel(b.dueDate)} and is still unpaid.`,
        `If it is still unpaid more than ${OWNER_DOWNGRADE_DAYS} days after its due date, ${b.hostelName}'s paid features are paused until it is paid. ${ownerPlanPage(b.hostelId)}`,
      ],
      true,
    ),
    ...sms(
      [rupees(b.amount), b.hostelName, dateLabel(b.dueDate)],
      `your plan bill of ${rupees(b.amount)} for ${b.hostelName}, due ${dateLabel(b.dueDate)}, is overdue. Pay it on the Hostels website.`,
    ),
  };
}

/** How the code stands in the email, so the copy the outbox keeps can drop it once sent (forgetCode). */
const CODE_LINE = /Your code is \d{6}/g;

/**
 * The code that proves an email address. Sent to an address nobody has proved yet, so it says what to do if the reader
 * never asked for it, and carries nothing else of theirs (no name: the address may be a stranger's).
 */
export function emailCode(code: string, minutes: number): Message {
  return {
    subject: 'Confirm your email address for Hostels',
    text: [
      'Hi,',
      '',
      `Someone added this email address to a Hostels account. To confirm it is yours, enter this code on your account page in the Hostels app or website within ${minutes} minutes. Your code is ${code}`,
      '',
      'If you did not ask for this, you can ignore this email: we send nothing more to this address unless the code is entered.',
      '',
      'This is an automatic message from Hostels. Never share this code with anyone.',
    ].join('\n'),
    // Email only (EMAIL_ONLY_NOTIFICATION_KINDS): there is no text template for it.
    smsVars: [],
    smsText: '',
  };
}

/** The email-code message with the code masked, for the copy kept after it was sent, skipped or given up. */
export const forgetCode = (text: string) => text.replace(CODE_LINE, 'Your code is ******');
