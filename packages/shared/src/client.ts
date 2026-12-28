import type {
  ChangePasswordInput,
  DeleteAccountInput,
  HostelInput,
  HostelUpdateInput,
  IssueInput,
  IssueUpdateInput,
  LoginInput,
  MenuWeekInput,
  FoodPlanChangeInput,
  MoveInput,
  PostInput,
  RegisterInput,
  RentRecordInput,
  RequestOtpInput,
  ResidentInput,
  ReviewInput,
  RoomTypeInput,
  RoomTypeUpdateInput,
  SearchInput,
  SkipInput,
  SubscribeInput,
  UpdateMeInput,
  VerifyEmailInput,
  VerifyOtpInput,
  VerifyPaymentInput,
  VisitFollowUpInput,
  VisitRequestInput,
} from './schemas';
import type {
  AdminStats,
  ApiErrorBody,
  Area,
  AuthSession,
  CheckoutOrder,
  AuthMethods,
  CommunityPost,
  EscalatedIssue,
  OwnerInsights,
  OwnerIssueSummary,
  ErrorCode,
  FoodPartner,
  Headcount,
  ClientAddress,
  Health,
  Hostel,
  HostelDetail,
  HostelPhoto,
  Invoice,
  IssueDetail,
  IssueStatus,
  IssueView,
  MenuWeek,
  PublicHostelDetail,
  DeletionStatus,
  FoodPlanChange,
  MoveRequest,
  MySignals,
  MyMenu,
  MyResidency,
  MySubscription,
  MyVisit,
  EmailCodeSent,
  OtpSent,
  OwnerHomeHostel,
  OwnerHostelDetail,
  OwnerInvoice,
  OwnerPayouts,
  OwnerPlanInfo,
  OwnerVisit,
  AdminPaymentException,
  PaymentExceptionStatus,
  PaymentMode,
  PaymentPage,
  PayoutView,
  PlatformRevenue,
  Residency,
  RentSheet,
  Review,
  SharingType,
  RoomType,
  Receipt,
  SearchResult,
  StaffStats,
  Subscriber,
  Subscription,
  User,
  VisitOutcome,
  VisitRequest,
  VisitStatus,
  VisitSummary,
} from './types';
import type {
  AdminFlaggedReview,
  AdminHiddenContent,
  AdminHiddenReview,
  AdminHostel,
  AdminListing,
  AdminOwnerInvoice,
  AdminOwnerPlan,
  AdminPartnerApplication,
  AdminReport,
  ListingChange,
  AuditAction,
  AuditEvent,
  BrandKit,
  OwnerPartnerInfo,
  PartnerApplication,
  PartnerStandardId,
  TeamHostel,
} from './owner-admin';
import type {
  ExpenseCategory,
  ExpenseInput,
  HouseholdCreateInput,
  HouseholdDetail,
  HouseholdExpense,
  HouseholdInviteInput,
  HouseholdMember,
  HouseholdMonth,
  HouseholdPayment,
  HouseholdPaymentInput,
  MyHouseholds,
} from './household';
import type {
  BudgetInput,
  GroupOrder,
  GroupOrderCreateInput,
  GroupOrderItemInput,
  GroupOrderPlaced,
  HouseholdBudget,
  HouseholdInsights,
  PriceBoardItem,
  PriceInput,
  PriceQuote,
} from './household-money';
import type { Deposit, DepositInput, DepositRefundInput, OwnerDeposits } from './deposits';
import type { HostelExpense, HostelExpenseInput, MonthProfit } from './hostel-expenses';
import type { RemindAllResult, RentReminder, RentReminderInput } from './rent-reminders';
import type { HostelTeamRole, MyTeamHostel, TeamMember, TeamMemberInput } from './hostel-team';
import type { InviteClaim, InviteInfo, InviteLink } from './invite-links';
import type { AdminFlat, AdminFlatReport, FlatCard, FlatDetail, FlatInput, FlatSearch, FlatStatus, FlatUpdate, MyFlat, MyFlats } from './flats';
import type { AdminOffer, Brand, BrandInput, OfferClaim, OfferInput, OfferView } from './offers';
import type { Meal } from './pricing';
import type { AdminRoommateReport, MyRoommateProfile, RoommateCard, RoommateProfileInput, RoommateRequestView } from './roommates';
import type { Suggestions } from './seeker';
import type { OwnerPlanTier } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string,
    public issues?: ApiErrorBody['issues'],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A heading for a failed load: the server answered with a fault, or it could not be reached at all. */
export function failureTitle(e: unknown): string {
  if (e instanceof ApiError) return e.status >= 500 ? 'Hostels is having trouble' : 'Something went wrong';
  return "Can't reach Hostels";
}

type TokenSource = () => string | null | undefined | Promise<string | null | undefined>;
type Query = Record<string, string | number | boolean | undefined | null>;

export type RequestOptions = { method?: string; body?: unknown; query?: Query; headers?: Record<string, string> };

/** Typed API client shared by the website and the mobile app. */
export function createApiClient(baseUrl: string, getToken: TokenSource = () => null, fetchImpl: typeof fetch = fetch) {
  const base = baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
    const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
    if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetchImpl(url.toString(), {
        method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
        headers,
        body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      });
    } catch (e) {
      // Native fetch on Android rejects with a plain Error, so every request that gets no answer reads as a network TypeError.
      throw e instanceof TypeError ? e : new TypeError(e instanceof Error ? e.message : 'Network request failed', { cause: e });
    }
    const text = await res.text();
    const data = text ? safeJson(text) : null;
    if (!res.ok) {
      const body = (data ?? {}) as Partial<ApiErrorBody>;
      throw new ApiError(res.status, body.error ?? 'internal', body.message ?? `Request failed (${res.status})`, body.issues);
    }
    return data as T;
  }

  return {
    request,
    health: () => request<Health>('/'),
    /** The caller's own address as the API's rate limits count it: a deploy check of the proxy settings. */
    clientAddress: () => request<ClientAddress>('/client-address'),
    auth: {
      methods: () => request<AuthMethods>('/auth/methods'),
      register: (input: RegisterInput) => request<AuthSession>('/auth/register', { body: input }),
      login: (input: LoginInput) => request<AuthSession>('/auth/login', { body: input }),
      demo: (phone: string) => request<AuthSession>('/auth/demo', { body: { phone } }),
      requestOtp: (input: RequestOtpInput) => request<OtpSent>('/auth/otp', { body: input }),
      verifyOtp: (input: VerifyOtpInput) => request<AuthSession>('/auth/verify', { body: input }),
      logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
      handoff: () => request<{ code: string; expiresInSeconds: number }>('/auth/handoff', { method: 'POST' }),
      redeemHandoff: (code: string) => request<AuthSession>('/auth/handoff/redeem', { body: { code } }),
    },
    me: {
      get: () => request<User>('/me'),
      update: (input: UpdateMeInput) => request<User>('/me', { method: 'PATCH', body: input }),
      /** Mails a code to the account's address; entering it (`verifyEmail`) proves the address, so mail can go there. */
      sendEmailCode: () => request<EmailCodeSent>('/me/email/code', { method: 'POST' }),
      verifyEmail: (input: VerifyEmailInput) => request<User>('/me/email/verify', { body: input }),
      setPassword: (input: ChangePasswordInput) => request<{ ok: true }>('/me/password', { body: input }),
      /** Everything we hold about me, as one JSON document (DPDP Act 2023). */
      exportData: () => request<Record<string, unknown>>('/me/export'),
      deletionStatus: () => request<DeletionStatus>('/me/deletion'),
      /** Deletes the account and signs out everywhere. Cannot be undone. */
      deleteAccount: (input: DeleteAccountInput) => request<{ ok: true }>('/me/delete', { body: input }),
      subscription: () => request<MySubscription | null>('/me/subscription'),
      cancelSubscription: () => request<Subscription>('/me/subscription/cancel', { method: 'POST' }),
      invoices: () => request<Invoice[]>('/me/invoices'),
      /** The receipt for one of my paid bills; 404 for any other bill. */
      receipt: (invoiceId: string) => request<Receipt>(`/me/invoices/${seg(invoiceId)}/receipt`),
      menu: (days = 7) => request<MyMenu>('/me/menu', { query: { days } }),
      skip: (input: SkipInput) => request('/me/skips', { body: input }),
      unskip: (date: string, meal: Meal) => request<{ ok: true }>(`/me/skips/${date}/${meal}`, { method: 'DELETE' }),
      moves: () => request<MoveRequest[]>('/me/moves'),
      move: (input: MoveInput) => request<MoveRequest>('/me/moves', { body: input }),
      cancelMove: (id: string) => request<MoveRequest>(`/me/moves/${id}`, { method: 'DELETE' }),
      /** Change the food plan or diet from the next unpaid bill; replaces a change already scheduled. */
      changeFoodPlan: (input: FoodPlanChangeInput) => request<FoodPlanChange>('/me/food-plan', { body: input }),
      cancelFoodPlanChange: (id: string) => request<FoodPlanChange>(`/me/food-plan/${id}`, { method: 'DELETE' }),
      visits: () => request<MyVisit[]>('/me/visits'),
      cancelVisit: (id: string) => request<VisitRequest>(`/me/visits/${seg(id)}`, { method: 'DELETE' }),
      residencies: () => request<MyResidency[]>('/me/residencies'),
      acceptResidency: (id: string) => request<Residency>(`/me/residencies/${id}/accept`, { method: 'POST' }),
      declineResidency: (id: string) => request<Residency>(`/me/residencies/${id}/decline`, { method: 'POST' }),
      moveOut: (id: string) => request<Residency>(`/me/residencies/${id}/move-out`, { method: 'POST' }),
      setDirectory: (id: string, directoryOptIn: boolean) =>
        request<Residency>(`/me/residencies/${id}`, { method: 'PATCH', body: { directoryOptIn } }),
      /** "Got it" on rent reminders for this stay; the owner sees them as seen. */
      rentRemindersSeen: (id: string) => request<{ seen: number }>(`/me/residencies/${seg(id)}/rent-reminders/seen`, { method: 'POST' }),
      /** What an invite link is for, and claiming it as the signed-in person (PRP-24). */
      invite: (token: string) => request<InviteInfo>(`/invites/${seg(token)}`),
      claimInvite: (token: string) => request<InviteClaim>(`/invites/${seg(token)}/claim`, { method: 'POST' }),
      /** Hostels I help run on an owner's team (PRP-23), and leaving one. */
      team: () => request<MyTeamHostel[]>('/me/team'),
      leaveTeam: (memberId: string) => request<{ ok: true; hostelName: string }>(`/me/team/${seg(memberId)}/leave`, { method: 'POST' }),
    },
    hostels: {
      search: (input: SearchInput = {}) => request<SearchResult>('/hostels', { query: input as Query }),
      // Slugs and ids come from URLs and form fields, so each is one encoded path segment.
      get: (slug: string) => request<PublicHostelDetail>(`/hostels/${seg(slug)}`),
      reviews: (slug: string, page = 1) => request<Review[]>(`/hostels/${seg(slug)}/reviews`, { query: { page } }),
      menu: (slug: string, date?: string) => request<MenuWeek | null>(`/hostels/${seg(slug)}/menu`, { query: { date } }),
      /** Areas and hostel names matching what a seeker has typed so far. */
      suggest: (q: string, limit?: number) => request<Suggestions>('/suggest', { query: { q, limit } }),
      areas: () => request<Area[]>('/areas'),
      sitemap: () => request<{ hostels: { slug: string; area: string }[]; areas: Area[] }>('/sitemap-data'),
      foodPartners: () => request<FoodPartner[]>('/food-partners'),
      recordView: (slug: string) => request<{ ok: true }>(`/hostels/${seg(slug)}/view`, { method: 'POST' }),
      requestVisit: (hostelId: string, input: VisitRequestInput) => request<VisitRequest>(`/hostels/${seg(hostelId)}/visits`, { body: input }),
      subscribe: (hostelId: string, input: SubscribeInput) =>
        request<{ subscription: Subscription; invoice: Invoice }>(`/hostels/${seg(hostelId)}/subscribe`, { body: input }),
      review: (hostelId: string, input: ReviewInput) => request<Review>(`/hostels/${hostelId}/review`, { method: 'PUT', body: input }),
      flagReview: (reviewId: string, reason: string) => request<{ ok: true }>(`/reviews/${seg(reviewId)}/flag`, { body: { reason } }),
    },
    resident: {
      issues: (hostelId: string, status?: IssueStatus) => request<IssueView[]>(`/hostels/${hostelId}/issues`, { query: { status } }),
      reportIssue: (hostelId: string, input: IssueInput) => request<IssueView>(`/hostels/${hostelId}/issues`, { body: input }),
      issue: (id: string) => request<IssueDetail>(`/issues/${id}`),
      updateIssue: (id: string, input: IssueUpdateInput) => request<IssueDetail>(`/issues/${id}/updates`, { body: input }),
      upvote: (id: string, on: boolean) => request<IssueDetail>(`/issues/${id}/upvote`, { method: on ? 'PUT' : 'DELETE' }),
      feed: (hostelId: string) => request<CommunityPost[]>(`/hostels/${hostelId}/community`),
      post: (hostelId: string, input: PostInput) => request(`/hostels/${hostelId}/community`, { body: input }),
      comment: (postId: string, body: string) => request(`/posts/${postId}/comments`, { body: { body } }),
      like: (postId: string, on: boolean) => request<{ likes: number; likedByMe: boolean }>(`/posts/${postId}/like`, { method: on ? 'PUT' : 'DELETE' }),
      deletePost: (postId: string) => request<{ ok: true }>(`/posts/${postId}`, { method: 'DELETE' }),
      deleteComment: (id: string) => request<{ ok: true }>(`/comments/${id}`, { method: 'DELETE' }),
      moderatePost: (postId: string, patch: { hidden?: boolean; pinned?: boolean }) =>
        request(`/posts/${postId}`, { method: 'PATCH', body: patch }),
      moderateComment: (id: string, hidden: boolean) => request(`/comments/${id}`, { method: 'PATCH', body: { hidden } }),
      report: (type: 'post' | 'comment', id: string, reason: string) =>
        request<{ ok: true }>(`/${type === 'post' ? 'posts' : 'comments'}/${id}/report`, { body: { reason } }),
      directory: (hostelId: string) => request<{ name: string; sharing: SharingType | null; since: string }[]>(`/hostels/${hostelId}/directory`),
      /** Issues I reported at any hostel, newest first; read-only at hostels I've moved out of. */
      myIssues: () => request<IssueView[]>('/me/issues'),
      /** Badge counts: my issues with updates I haven't opened yet. */
      signals: () => request<MySignals>('/me/signals'),
    },
    payments: {
      page: (invoiceId: string) => request<PaymentPage>(`/payments/${invoiceId}`),
      order: (invoiceId: string) => request<CheckoutOrder>(`/payments/${invoiceId}/order`, { method: 'POST' }),
      verify: (invoiceId: string, input: VerifyPaymentInput) => request<PaymentPage>(`/payments/${invoiceId}/verify`, { body: input }),
      simulate: (invoiceId: string) => request<PaymentPage>(`/payments/${invoiceId}/simulate`, { method: 'POST' }),
    },
    owner: {
      hostels: () => request<Hostel[]>('/owner/hostels'),
      home: () => request<OwnerHomeHostel[]>('/owner/home'),
      hostel: (id: string) => request<OwnerHostelDetail>(`/owner/hostels/${seg(id)}`),
      create: (input: HostelInput) => request<Hostel>('/owner/hostels', { body: input }),
      update: (id: string, input: HostelUpdateInput) => request<Hostel>(`/owner/hostels/${seg(id)}`, { method: 'PATCH', body: input }),
      submit: (id: string) => request<Hostel>(`/owner/hostels/${seg(id)}/submit`, { method: 'POST' }),
      applyPartner: (id: string) => request<Hostel>(`/owner/hostels/${seg(id)}/partner`, { method: 'POST' }),
      addRoom: (id: string, input: RoomTypeInput) => request<RoomType>(`/owner/hostels/${seg(id)}/rooms`, { body: input }),
      updateRoom: (roomId: string, input: RoomTypeUpdateInput) => request<RoomType>(`/owner/rooms/${seg(roomId)}`, { method: 'PATCH', body: input }),
      deleteRoom: (roomId: string) => request<{ ok: true }>(`/owner/rooms/${seg(roomId)}`, { method: 'DELETE' }),
      /** `photo` is the `upload` receipt from `POST /uploads` with purpose `listing`. */
      addPhoto: (id: string, photo: string) => request<HostelPhoto>(`/owner/hostels/${seg(id)}/photos`, { body: { photo } }),
      deletePhoto: (id: string, photoId: string) => request<{ ok: true }>(`/owner/hostels/${seg(id)}/photos/${seg(photoId)}`, { method: 'DELETE' }),
      reorderPhotos: (id: string, photoIds: string[]) => request<HostelPhoto[]>(`/owner/hostels/${seg(id)}/photos/order`, { method: 'PUT', body: { photoIds } }),
      /** `due`: open enquiries whose call-back date is today or earlier, oldest first (PRP-19). */
      visits: (status?: VisitStatus, opts: { due?: boolean } = {}) => request<OwnerVisit[]>('/owner/visits', { query: { status, due: opts.due } }),
      visitSummary: () => request<VisitSummary>('/owner/visits/summary'),
      setVisit: (id: string, status: VisitStatus, outcome?: VisitOutcome) =>
        request<VisitRequest>(`/owner/visits/${seg(id)}`, { method: 'PATCH', body: { status, outcome } }),
      setVisitFollowUp: (id: string, input: VisitFollowUpInput) => request<OwnerVisit>(`/owner/visits/${seg(id)}/follow-up`, { method: 'PUT', body: input }),
      menu: (id: string, weekStart: string) => request<MenuWeek | null>(`/owner/hostels/${seg(id)}/menus/${seg(weekStart)}`),
      saveMenu: (id: string, weekStart: string, input: MenuWeekInput) =>
        request<MenuWeek>(`/owner/hostels/${seg(id)}/menus/${seg(weekStart)}`, { method: 'PUT', body: input }),
      copyLastWeek: (id: string, weekStart: string) => request<MenuWeek>(`/owner/hostels/${seg(id)}/menus/${seg(weekStart)}/copy-last`, { method: 'POST' }),
      headcount: (id: string, date?: string) => request<Headcount>(`/owner/hostels/${seg(id)}/headcount`, { query: { date } }),
      subscribers: (id: string) => request<Subscriber[]>(`/owner/hostels/${seg(id)}/subscribers`),
      endUnpaidPlan: (id: string, subscriptionId: string) =>
        request<Subscription>(`/owner/hostels/${seg(id)}/subscribers/${seg(subscriptionId)}/end-unpaid`, { method: 'POST' }),
      payouts: () => request<OwnerPayouts>('/owner/payouts'),
      plan: (id: string) => request<OwnerPlanInfo>(`/owner/hostels/${seg(id)}/plan`),
      changePlan: (id: string, plan: OwnerPlanTier) => request<OwnerPlanInfo>(`/owner/hostels/${seg(id)}/plan`, { body: { plan } }),
      residents: (id: string) => request<Residency[]>(`/owner/hostels/${seg(id)}/residents`),
      addResident: (id: string, input: ResidentInput) => request<Residency>(`/owner/hostels/${seg(id)}/residents`, { body: input }),
      endResident: (id: string, rid: string, endDate: string) =>
        request<Residency>(`/owner/hostels/${seg(id)}/residents/${seg(rid)}/end`, { body: { endDate } }),
      rent: (id: string, month?: string) => request<RentSheet>(`/owner/hostels/${seg(id)}/rent`, { query: { month } }),
      recordRent: (id: string, rid: string, input: RentRecordInput) => request(`/owner/hostels/${seg(id)}/rent/${seg(rid)}`, { method: 'PUT', body: input }),
      remindRent: (id: string, rid: string, input: RentReminderInput) =>
        request<RentReminder>(`/owner/hostels/${seg(id)}/rent/${seg(rid)}/remind`, { body: input }),
      remindAllRent: (id: string, input: RentReminderInput) => request<RemindAllResult>(`/owner/hostels/${seg(id)}/rent/remind`, { body: input }),
      /** The hostel's team: a manager or warden with their own login (PRP-23). */
      team: (id: string) => request<TeamMember[]>(`/owner/hostels/${seg(id)}/team`),
      addTeamMember: (id: string, input: TeamMemberInput) => request<TeamMember>(`/owner/hostels/${seg(id)}/team`, { body: input }),
      setTeamRole: (id: string, mid: string, role: HostelTeamRole) => request<TeamMember>(`/owner/hostels/${seg(id)}/team/${seg(mid)}`, { method: 'PATCH', body: { role } }),
      removeTeamMember: (id: string, mid: string) => request<{ ok: true }>(`/owner/hostels/${seg(id)}/team/${seg(mid)}`, { method: 'DELETE' }),
      /** A private link to claim an invited stay or a team place without SMS (PRP-24); a new one replaces the old. */
      stayInviteLink: (id: string, rid: string) => request<InviteLink>(`/owner/hostels/${seg(id)}/residents/${seg(rid)}/invite-link`, { method: 'POST' }),
      teamInviteLink: (id: string, mid: string) => request<InviteLink>(`/owner/hostels/${seg(id)}/team/${seg(mid)}/invite-link`, { method: 'POST' }),
      /** Deposits for residents the owner added (PRP-20); a refund is final. */
      deposits: (id: string) => request<OwnerDeposits>(`/owner/hostels/${seg(id)}/deposits`),
      recordDeposit: (id: string, rid: string, input: DepositInput) =>
        request<Deposit>(`/owner/hostels/${seg(id)}/residents/${seg(rid)}/deposit`, { method: 'PUT', body: input }),
      refundDeposit: (id: string, rid: string, input: DepositRefundInput) =>
        request<Deposit>(`/owner/hostels/${seg(id)}/residents/${seg(rid)}/deposit/refund`, { body: input }),
      /** Expenses and a month's profit (PRP-21); the month defaults to this one. */
      expenses: (id: string, month?: string) => request<HostelExpense[]>(`/owner/hostels/${seg(id)}/expenses`, { query: { month } }),
      addExpense: (id: string, input: HostelExpenseInput) => request<HostelExpense>(`/owner/hostels/${seg(id)}/expenses`, { body: input }),
      deleteExpense: (id: string, expenseId: string) => request<{ ok: true }>(`/owner/hostels/${seg(id)}/expenses/${seg(expenseId)}`, { method: 'DELETE' }),
      profit: (id: string, month?: string) => request<MonthProfit>(`/owner/hostels/${seg(id)}/profit`, { query: { month } }),
      issues: () => request<IssueView[]>('/owner/issues'),
      issueSummary: () => request<OwnerIssueSummary>('/owner/issues/summary'),
      reports: () => request<{ id: string; targetType: string; targetId: string; reason: string; hostelName: string; createdAt: string }[]>('/owner/reports'),
      /** Unreplied first, then newest; 20 a page. */
      reviews: (id: string, page = 1) => request<Review[]>(`/owner/hostels/${seg(id)}/reviews`, { query: { page } }),
      reply: (reviewId: string, reply: string) => request<Review>(`/owner/reviews/${seg(reviewId)}/reply`, { body: { reply } }),
      /** Changes a reply already posted; the review then shows it as edited. */
      editReply: (reviewId: string, reply: string) => request<Review>(`/owner/reviews/${seg(reviewId)}/reply`, { method: 'PUT', body: { reply } }),
      insights: (id: string, month?: string) => request<OwnerInsights>(`/owner/hostels/${seg(id)}/insights`, { query: { month } }),
      partnerInfo: (id: string) => request<OwnerPartnerInfo>(`/owner/hostels/${seg(id)}/partner`),
      brandKit: (id: string) => request<BrandKit>(`/owner/hostels/${seg(id)}/brand-kit`),
    },
    /** Partner offers (PRP-18): brands appear only once a deal is signed. */
    offers: {
      mine: () => request<OfferView[]>('/offers'),
      claim: (id: string) => request<OfferClaim>(`/offers/${seg(id)}/claim`, { method: 'POST' }),
    },
    /** Finding a roommate (PRP-16): phones show only after both people accept. */
    roommates: {
      browse: () => request<RoommateCard[]>('/roommates'),
      me: () => request<MyRoommateProfile>('/roommates/me'),
      save: (input: RoommateProfileInput) => request<MyRoommateProfile>('/roommates/me', { method: 'PUT', body: input }),
      remove: () => request<{ ok: true }>('/roommates/me', { method: 'DELETE' }),
      pause: (paused: boolean) => request<MyRoommateProfile>('/roommates/me/pause', { body: { paused } }),
      requests: () => request<RoommateRequestView[]>('/roommates/requests'),
      ask: (profileId: string, note = '') => request<{ id: string }>(`/roommates/${seg(profileId)}/request`, { body: { note } }),
      accept: (requestId: string) => request<{ ok: true }>(`/roommates/requests/${seg(requestId)}/accept`, { method: 'POST' }),
      decline: (requestId: string) => request<{ ok: true }>(`/roommates/requests/${seg(requestId)}/decline`, { method: 'POST' }),
      block: (profileId: string) => request<{ ok: true }>(`/roommates/${seg(profileId)}/block`, { method: 'POST' }),
      report: (profileId: string, reason: string) => request<{ id: string }>(`/roommates/${seg(profileId)}/report`, { body: { reason } }),
    },
    /** Flats and rooms to rent (PRP-17): reviewed before going live; the address is never public. */
    flats: {
      search: (q: FlatSearch = {}) => request<FlatCard[]>('/flats', { query: q }),
      get: (id: string) => request<FlatDetail>(`/flats/${seg(id)}`),
      mine: () => request<MyFlats>('/flats/mine'),
      create: (input: FlatInput) => request<MyFlat>('/flats', { body: input }),
      update: (id: string, input: FlatUpdate) => request<MyFlat>(`/flats/${seg(id)}`, { method: 'PUT', body: input }),
      renew: (id: string) => request<MyFlat>(`/flats/${seg(id)}/renew`, { method: 'POST' }),
      withdraw: (id: string) => request<MyFlat>(`/flats/${seg(id)}/withdraw`, { method: 'POST' }),
      ask: (id: string, input: { preferredDate: string; message?: string }) => request<{ id: string }>(`/flats/${seg(id)}/requests`, { body: input }),
      accept: (requestId: string) => request<{ ok: true }>(`/flats/requests/${seg(requestId)}/accept`, { method: 'POST' }),
      decline: (requestId: string) => request<{ ok: true }>(`/flats/requests/${seg(requestId)}/decline`, { method: 'POST' }),
      report: (id: string, reason: string) => request<{ id: string }>(`/flats/${seg(id)}/report`, { body: { reason } }),
    },
    /** Shared homes (PRP-15): who paid, who owes whom. Records only; money moves in people's own UPI apps. */
    households: {
      mine: () => request<MyHouseholds>('/households'),
      create: (input: HouseholdCreateInput) => request<HouseholdDetail>('/households', { body: input }),
      get: (id: string) => request<HouseholdDetail>(`/households/${seg(id)}`),
      invite: (id: string, input: HouseholdInviteInput) => request<HouseholdMember>(`/households/${seg(id)}/members`, { body: input }),
      accept: (memberId: string) => request<HouseholdDetail>(`/households/invites/${seg(memberId)}/accept`, { method: 'POST' }),
      decline: (memberId: string) => request<{ ok: true }>(`/households/invites/${seg(memberId)}/decline`, { method: 'POST' }),
      leave: (id: string) => request<{ ok: true }>(`/households/${seg(id)}/leave`, { method: 'POST' }),
      setUpi: (id: string, upiId: string | null) => request<HouseholdMember>(`/households/${seg(id)}/upi`, { method: 'PUT', body: { upiId } }),
      addExpense: (id: string, input: ExpenseInput) => request<HouseholdExpense>(`/households/${seg(id)}/expenses`, { body: input }),
      removeExpense: (id: string, expenseId: string) => request<{ ok: true }>(`/households/${seg(id)}/expenses/${seg(expenseId)}`, { method: 'DELETE' }),
      recordPayment: (id: string, input: HouseholdPaymentInput) => request<HouseholdPayment>(`/households/${seg(id)}/payments`, { body: input }),
      month: (id: string, month?: string) => request<HouseholdMonth>(`/households/${seg(id)}/month`, { query: { month } }),
      setBudget: (id: string, category: ExpenseCategory, input: BudgetInput) =>
        request<HouseholdBudget[]>(`/households/${seg(id)}/budgets/${seg(category)}`, { method: 'PUT', body: input }),
      removeBudget: (id: string, category: ExpenseCategory) => request<HouseholdBudget[]>(`/households/${seg(id)}/budgets/${seg(category)}`, { method: 'DELETE' }),
      insights: (id: string, month?: string) => request<HouseholdInsights>(`/households/${seg(id)}/insights`, { query: { month } }),
      prices: (id: string, q?: string) => request<PriceBoardItem[]>(`/households/${seg(id)}/prices`, { query: { q } }),
      notePrice: (id: string, input: PriceInput) => request<PriceQuote>(`/households/${seg(id)}/prices`, { body: input }),
      removePrice: (id: string, priceId: string) => request<{ ok: true }>(`/households/${seg(id)}/prices/${seg(priceId)}`, { method: 'DELETE' }),
      groupOrders: (id: string) => request<GroupOrder[]>(`/households/${seg(id)}/group-orders`),
      openGroupOrder: (id: string, input: GroupOrderCreateInput) => request<GroupOrder>(`/households/${seg(id)}/group-orders`, { body: input }),
      addOrderItem: (id: string, orderId: string, input: GroupOrderItemInput) =>
        request<GroupOrder>(`/households/${seg(id)}/group-orders/${seg(orderId)}/items`, { body: input }),
      removeOrderItem: (id: string, orderId: string, itemId: string) =>
        request<GroupOrder>(`/households/${seg(id)}/group-orders/${seg(orderId)}/items/${seg(itemId)}`, { method: 'DELETE' }),
      placeGroupOrder: (id: string, orderId: string, deliveryFee: number) =>
        request<GroupOrderPlaced>(`/households/${seg(id)}/group-orders/${seg(orderId)}/place`, { body: { deliveryFee } }),
      cancelGroupOrder: (id: string, orderId: string) => request<GroupOrder>(`/households/${seg(id)}/group-orders/${seg(orderId)}/cancel`, { method: 'POST' }),
    },
    admin: {
      /** Staff get the work-queue counts only; `'revenue' in stats` tells the two apart. */
      stats: () => request<AdminStats | StaffStats>('/admin/stats'),
      escalatedIssues: () => request<EscalatedIssue[]>('/admin/issues/escalated'),
      hostels: (filter: { status?: string; partnerStatus?: string; q?: string; recheck?: boolean; limit?: number; offset?: number } = {}) =>
        request<AdminHostel[]>('/admin/hostels', { query: filter }),
      /** Like `hostels`, with each one's photos and rooms: the review queue in one call. */
      listingQueue: (filter: { status?: string; q?: string; limit?: number; offset?: number } = {}) =>
        request<AdminListing[]>('/admin/listing-queue', { query: filter }),
      hostel: (id: string) => request<TeamHostel<HostelDetail>>(`/admin/hostels/${id}`),
      approve: (id: string) => request<TeamHostel>(`/admin/hostels/${id}/approve`, { method: 'POST' }),
      reject: (id: string, reason: string) => request<TeamHostel>(`/admin/hostels/${id}/reject`, { body: { reason } }),
      verifyPartner: (id: string, platformFeePct: number, inspection?: { checklist: PartnerStandardId[]; note?: string }) =>
        request<Hostel>(`/admin/hostels/${id}/partner/verify`, { body: { platformFeePct, ...inspection } }),
      partnerApplications: (status?: 'applied' | 'verified' | 'rejected') =>
        request<AdminPartnerApplication[]>('/admin/partner-applications', { query: { status } }),
      saveChecklist: (id: string, checklist: PartnerStandardId[], note = '') =>
        request<PartnerApplication>(`/admin/hostels/${id}/partner/checklist`, { method: 'PUT', body: { checklist, note } }),
      rejectPartner: (id: string, reason: string) => request<Hostel>(`/admin/hostels/${id}/partner/reject`, { body: { reason } }),
      listingChanges: (filter: { recheck?: boolean; hostelId?: string; before?: string; limit?: number } = {}) =>
        request<ListingChange[]>('/admin/listing-changes', { query: filter }),
      recheckPartner: (id: string, checklist: PartnerStandardId[], note: string) =>
        request<AdminHostel>(`/admin/hostels/${seg(id)}/partner/recheck`, { body: { checklist, note } }),
      brands: () => request<Brand[]>('/admin/brands'),
      addBrand: (input: BrandInput) => request<Brand>('/admin/brands', { body: input }),
      setBrandActive: (id: string, active: boolean) => request<Brand>(`/admin/brands/${seg(id)}`, { method: 'PATCH', body: { active } }),
      offers: () => request<AdminOffer[]>('/admin/offers'),
      addOffer: (input: OfferInput) => request<AdminOffer>('/admin/offers', { body: input }),
      setOfferActive: (id: string, active: boolean) => request<AdminOffer>(`/admin/offers/${seg(id)}`, { method: 'PATCH', body: { active } }),
      roommateReports: () => request<AdminRoommateReport[]>('/admin/roommate-reports'),
      hideRoommate: (reportId: string) => request<{ ok: true }>(`/admin/roommate-reports/${seg(reportId)}/hide`, { method: 'POST' }),
      dismissRoommateReport: (reportId: string) => request<{ ok: true }>(`/admin/roommate-reports/${seg(reportId)}/dismiss`, { method: 'POST' }),
      flats: (status: FlatStatus = 'pending') => request<AdminFlat[]>('/admin/flats', { query: { status } }),
      approveFlat: (id: string) => request<MyFlat>(`/admin/flats/${seg(id)}/approve`, { method: 'POST' }),
      rejectFlat: (id: string, reason: string) => request<MyFlat>(`/admin/flats/${seg(id)}/reject`, { body: { reason } }),
      flatVisited: (id: string) => request<MyFlat>(`/admin/flats/${seg(id)}/visited`, { method: 'POST' }),
      flatReports: () => request<AdminFlatReport[]>('/admin/flat-reports'),
      takeDownFlat: (reportId: string) => request<MyFlat>(`/admin/flat-reports/${seg(reportId)}/takedown`, { method: 'POST' }),
      dismissFlatReport: (reportId: string) => request<{ ok: true }>(`/admin/flat-reports/${seg(reportId)}/dismiss`, { method: 'POST' }),
      setFee: (id: string, platformFeePct: number) => request<Hostel>(`/admin/hostels/${id}/fee`, { method: 'PATCH', body: { platformFeePct } }),
      foodPartners: () => request<FoodPartner[]>('/admin/food-partners'),
      addFoodPartner: (input: { name: string; cuisine?: string; logoUrl?: string | null; active?: boolean }) =>
        request<FoodPartner>('/admin/food-partners', { body: input }),
      updateFoodPartner: (id: string, input: Partial<{ name: string; cuisine: string; logoUrl: string | null; active: boolean }>) =>
        request<FoodPartner>(`/admin/food-partners/${id}`, { method: 'PATCH', body: input }),
      /** Newest first, a page at a time (default 100, at most 200). */
      subscriptions: (filter: { status?: string; limit?: number; offset?: number } = {}) =>
        request<{ subscription: Subscription; user: { id: string; name: string; phone: string }; hostelName: string }[]>('/admin/subscriptions', { query: filter }),
      moves: (page: { limit?: number; offset?: number } = {}) => request<MoveRequest[]>('/admin/moves', { query: page }),
      overdue: () => request<{ invoice: Invoice; userName: string; phone: string; hostelName: string }[]>('/admin/invoices/overdue'),
      ownerInvoices: (filter: { status?: string; mode?: PaymentMode; overdue?: boolean; q?: string } = {}) =>
        request<AdminOwnerInvoice[]>('/admin/owner-invoices', { query: filter }),
      ownerPlans: (filter: { plan?: OwnerPlanTier; suspended?: boolean; q?: string } = {}) =>
        request<AdminOwnerPlan[]>('/admin/owner-plans', { query: filter }),
      voidOwnerInvoice: (id: string, reason: string) => request<OwnerInvoice>(`/admin/owner-invoices/${id}/void`, { body: { reason } }),
      revenue: (month?: string) => request<PlatformRevenue>('/admin/revenue', { query: { month } }),
      paymentExceptions: (status?: PaymentExceptionStatus) =>
        request<AdminPaymentException[]>('/admin/payment-exceptions', { query: { status } }),
      markRefunded: (id: string, note: string) => request<AdminPaymentException>(`/admin/payment-exceptions/${id}/refunded`, { body: { note } }),
      payouts: (month?: string) => request<PayoutView[]>('/admin/payouts', { query: { month } }),
      generatePayouts: (month: string) => request<PayoutView[]>('/admin/payouts/generate', { body: { month } }),
      markPayoutPaid: (id: string) => request('/admin/payouts/' + id + '/paid', { method: 'POST' }),
      flaggedReviews: () => request<AdminFlaggedReview[]>('/admin/reviews/flagged'),
      hiddenReviews: () => request<AdminHiddenReview[]>('/admin/reviews/hidden'),
      hideReview: (id: string, reason: string) => request(`/admin/reviews/${seg(id)}/hide`, { body: { reason } }),
      unhideReview: (id: string) => request(`/admin/reviews/${seg(id)}/unhide`, { method: 'POST' }),
      /** Keeps a flagged review up and dismisses its flags, with the reason. */
      keepReview: (id: string, reason: string) => request<{ id: string; dismissed: number }>(`/admin/reviews/${seg(id)}/keep`, { body: { reason } }),
      reports: () => request<AdminReport[]>('/admin/reports'),
      hiddenContent: () => request<AdminHiddenContent[]>('/admin/content/hidden'),
      /** Hide (with a reason), show again, or keep (dismiss the reports, with a reason) a post or comment. */
      moderateContent: (type: 'post' | 'comment', id: string, action: 'hide' | 'unhide' | 'keep', reason?: string) =>
        request<{ hostelId: string; resolved: number }>(`/admin/content/${type}/${seg(id)}/${action}`, {
          method: 'POST',
          body: action === 'unhide' ? undefined : { reason },
        }),
      runJobs: () => request<Record<string, number>>('/admin/jobs/run', { method: 'POST' }),
      audit: (filter: { action?: AuditAction; targetId?: string; q?: string; before?: string; limit?: number } = {}) =>
        request<AuditEvent[]>('/admin/audit', { query: filter }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/**
 * One path segment, so `../me` can't climb out of the route it was meant for. A bare `.` or `..` would still be
 * read as a dot segment, and is never a real id or slug, so it becomes `...`, which matches nothing.
 */
const seg = (value: string) => (value === '.' || value === '..' ? '...' : encodeURIComponent(value));

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
