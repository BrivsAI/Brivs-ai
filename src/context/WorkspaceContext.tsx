import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { auth, db, formatFirebaseAuthError, handleFirestoreError, OperationType, signInWithGoogle, signOutAccount } from '../firebase';
import { authFetch } from '../utils/apiClient';
import {
  ADMIN_EMAIL,
  computeDefaultRenewalIso,
  generateAccessCode,
  hashAccessCode,
  maskAccessCode,
  normalizePlanTier,
  PLAN_CATALOG,
  PROVISIONAL_PASS_HOURS,
  type PaidPlanTier,
  type PlanTier,
  sanitizeText,
  STARTER_WORKFLOWS,
  type SubscriptionStatus,
  type WorkflowItem,
  type WorkspaceView,
} from '../utils/brivsHelpers';
import {
  buildBackupPayload,
  isDemoTradeId,
  mergeById,
  parseBackupJson,
  type BackupSummary,
} from '../utils/backupData';
import type { PaperTradeRecord } from '../utils/tradingEngine';
import type { PlanKey } from '../../shared/plans';
import {
  loadLocalTrackCalls,
  saveLocalTrackCalls,
  scoreCallsWithQuotes,
  type TrackCallRecord,
  type TrackOutcome,
} from '../utils/trackRecord';

export type SaveStatus = 'saved-local' | 'saving' | 'synced' | 'offline-saved';

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAtLabel: string;
}

export interface ConversationThread {
  id: string;
  title: string;
  mode: 'chat' | 'make' | 'research' | 'files';
  preview: string;
  messageCount: number;
  messages: ChatTurn[];
}

export interface SavedArtifactItem {
  id: string;
  kind: 'brand-project' | 'research-brief' | 'market-report' | 'file-summary';
  title: string;
  summary: string;
  content: string;
  createdAtLabel: string;
}

export interface PaymentRequestItem {
  id: string;
  ownerId: string;
  userEmail: string;
  userName: string;
  plan: PaidPlanTier;
  amountUsd: number;
  paymentMethod: 'venmo';
  venmoHandle: string;
  referenceCode: string;
  status: 'pending' | 'approved' | 'declined';
  createdAtLabel: string;
}

export interface AccessCodeItem {
  id: string;
  codeHint: string;
  plan: PaidPlanTier;
  source: 'venmo' | 'fourthwall' | 'gift';
  status: 'active' | 'redeemed' | 'revoked';
  redeemedEmail?: string;
}

export interface AdminMemberItem {
  uid: string;
  displayName: string;
  email: string;
  plan: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  renewsAt?: string | null;
  messagesUsed: number;
  analysesUsed: number;
}

interface LocalStorageSnapshot {
  theme: 'light' | 'dark' | 'oled';
  messagesUsed: number;
  analysesUsed: number;
  conversations: ConversationThread[];
  workflows: WorkflowItem[];
  trades: PaperTradeRecord[];
  projects: SavedArtifactItem[];
}

export type ReplyStyleOption = 'balanced' | 'step-by-step' | 'concise' | 'creative';

export interface PersonalAiProfile {
  replyStyle: ReplyStyleOption;
  focusContext: string;
}

const PERSONAL_PROFILE_KEY = 'brivs_personal_profile_v1';

function loadPersonalProfile(): PersonalAiProfile {
  try {
    const raw = localStorage.getItem(PERSONAL_PROFILE_KEY);
    if (!raw) return { replyStyle: 'balanced', focusContext: '' };
    const parsed = JSON.parse(raw) as Partial<PersonalAiProfile>;
    const validStyle =
      parsed.replyStyle && ['balanced', 'step-by-step', 'concise', 'creative'].includes(parsed.replyStyle)
        ? (parsed.replyStyle as ReplyStyleOption)
        : 'balanced';
    return {
      replyStyle: validStyle,
      focusContext: typeof parsed.focusContext === 'string' ? parsed.focusContext.slice(0, 400) : '',
    };
  } catch {
    return { replyStyle: 'balanced', focusContext: '' };
  }
}

const LOCAL_STORAGE_KEY = 'brivs_ai_workspace_v2';

const DEFAULT_TRADES: PaperTradeRecord[] = [
  {
    id: 'demo-trade-1',
    symbol: 'AAPL',
    direction: 'Long',
    entryPrice: 185.4,
    exitPrice: 191.2,
    quantity: 10,
    pnl: 58.0,
    setup: '20 SMA pullback',
    notes: 'Waited for daily close above prior day high before entering.',
    tradeDate: '2026-12-08',
  },
  {
    id: 'demo-trade-2',
    symbol: 'NVDA',
    direction: 'Long',
    entryPrice: 142.0,
    exitPrice: 139.5,
    quantity: 12,
    pnl: -30.0,
    setup: 'Breakout retest',
    notes: 'Volume was light on entry; respected stop loss without moving it.',
    tradeDate: '2026-12-11',
  },
];

function createDefaultSnapshot(): LocalStorageSnapshot {
  return {
    theme: 'light',
    messagesUsed: 0,
    analysesUsed: 0,
    conversations: [],
    workflows: STARTER_WORKFLOWS,
    trades: DEFAULT_TRADES,
    projects: [],
  };
}

function getUserCacheKey(uid: string): string {
  return `brivs_ai_cloud_cache_v1_${uid}`;
}

function loadCachedSnapshot(key: string): LocalStorageSnapshot | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalStorageSnapshot>;
    return {
      theme: parsed.theme === 'oled' ? 'oled' : parsed.theme === 'dark' ? 'dark' : 'light',
      messagesUsed: typeof parsed.messagesUsed === 'number' ? parsed.messagesUsed : 0,
      analysesUsed: typeof parsed.analysesUsed === 'number' ? parsed.analysesUsed : 0,
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      workflows: Array.isArray(parsed.workflows) && parsed.workflows.length > 0 ? parsed.workflows : STARTER_WORKFLOWS,
      trades: Array.isArray(parsed.trades) ? parsed.trades : DEFAULT_TRADES,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    };
  } catch {
    return null;
  }
}

function loadLocalSnapshot(): LocalStorageSnapshot {
  return loadCachedSnapshot(LOCAL_STORAGE_KEY) ?? createDefaultSnapshot();
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface WorkspaceContextValue {
  activeView: WorkspaceView;
  setActiveView: (view: WorkspaceView) => void;
  pendingChatPrompt: string | null;
  setPendingChatPrompt: (prompt: string | null) => void;
  launchChatWithPrompt: (prompt: string) => void;
  pendingMakeIdea: string | null;
  setPendingMakeIdea: (idea: string | null) => void;
  launchMakeWithIdea: (idea: string) => void;
  pendingImagePrompt: string | null;
  setPendingImagePrompt: (prompt: string | null) => void;
  launchImageWithPrompt: (prompt: string) => void;
  pendingResearchTopic: string | null;
  setPendingResearchTopic: (topic: string | null) => void;
  launchResearchWithTopic: (topic: string) => void;

  personalProfile: PersonalAiProfile;
  updatePersonalProfile: (next: PersonalAiProfile) => void;
  personalizeOpen: boolean;
  setPersonalizeOpen: (open: boolean) => void;
  helpOpen: boolean;
  helpTopic: string | null;
  openHelp: (topic?: string) => void;
  closeHelp: () => void;
  pendingTradingTab: string | null;
  setPendingTradingTab: (tab: string | null) => void;

  saveStatus: SaveStatus;
  lastSavedLabel: string | null;
  syncError: string | null;
  backupOpen: boolean;
  setBackupOpen: (open: boolean) => void;
  exportBackupJson: () => string;
  importBackupJson: (rawJson: string) => Promise<
    { ok: true; summary: BackupSummary } | { ok: false; error: string }
  >;

  user: User | null;
  isAdmin: boolean;
  isOwnerAdmin: boolean;
  authReady: boolean;
  isSyncing: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  recordSecurityAttempt: (params: {
    outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unauthorized_admin';
    method?: 'google' | 'admin_gate' | 'session';
    email?: string;
    reason?: string;
  }) => void;

  theme: 'light' | 'dark' | 'oled';
  toggleTheme: () => void;

  plan: PlanTier;
  serverTier: PlanKey;
  subscriptionStatus: SubscriptionStatus;
  renewalDate: string | null;
  billingCycle: 'monthly' | 'annual';
  messagesUsed: number;
  analysesUsed: number;
  incrementUsage: (kind: 'message' | 'analysis') => Promise<void>;
  refreshServerEntitlement: () => Promise<void>;

  myPaymentRequests: PaymentRequestItem[];
  hasProvisionalPassActive: boolean;
  submitVenmoPaymentRequest: (
    plan: PaidPlanTier,
    venmoHandle: string,
    referenceCode: string
  ) => Promise<{ requestId: string; provisionalUnlocked: boolean; notifiedChannels: string[] }>;
  redeemAccessCode: (rawCode: string) => Promise<{ plan: PaidPlanTier }>;

  adminPaymentRequests: PaymentRequestItem[];
  adminAccessCodes: AccessCodeItem[];
  adminUsers: AdminMemberItem[];
  loadAdminConsoleData: () => Promise<void>;
  adminApprovePayment: (request: PaymentRequestItem) => Promise<void>;
  adminDeclinePayment: (request: PaymentRequestItem) => Promise<void>;
  adminSetUserPlan: (
    userId: string,
    targetPlan: PlanTier,
    status: SubscriptionStatus,
    renewsAt?: string | null
  ) => Promise<void>;
  adminGenerateAccessCodes: (
    plan: PaidPlanTier,
    source: 'venmo' | 'gift',
    count: number
  ) => Promise<string[]>;
  adminRevokeAccessCode: (codeId: string) => Promise<void>;

  conversations: ConversationThread[];
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  startNewConversation: () => void;
  saveConversationTurn: (
    convId: string | null,
    userText: string,
    assistantText: string,
    mode?: 'chat' | 'make' | 'research' | 'files'
  ) => Promise<string>;
  deleteConversation: (convId: string) => Promise<void>;

  workflows: WorkflowItem[];
  saveWorkflow: (workflow: WorkflowItem) => Promise<void>;
  deleteWorkflow: (id: string) => Promise<void>;

  trades: PaperTradeRecord[];
  addTrade: (trade: PaperTradeRecord) => Promise<void>;
  deleteTrade: (id: string) => Promise<void>;

  projects: SavedArtifactItem[];
  saveArtifact: (artifact: Omit<SavedArtifactItem, 'id' | 'createdAtLabel'>) => Promise<SavedArtifactItem>;
  deleteArtifact: (id: string) => Promise<void>;

  analysisCalls: TrackCallRecord[];
  logAnalysisCall: (
    call: Omit<TrackCallRecord, 'id' | 'outcome'>
  ) => Promise<TrackCallRecord>;
  applyTrackCallQuotes: (
    quotesBySymbol: Record<string, number>,
    minMovePct?: number
  ) => Promise<number>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const initialLocal = loadLocalSnapshot();

  const [activeView, setActiveView] = useState<WorkspaceView>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view') as WorkspaceView | null;
      if (
        viewParam &&
        ['home', 'chat', 'make', 'images', 'hub', 'workflows', 'trading', 'research', 'files', 'copilot', 'plans', 'admin', 'tools', 'legal', 'whatsnew'].includes(viewParam)
      ) {
        return viewParam;
      }
      if (params.get('autostart') === '1') {
        return 'chat';
      }
    }
    return 'home';
  });

  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [pendingMakeIdea, setPendingMakeIdea] = useState<string | null>(null);
  const [pendingImagePrompt, setPendingImagePrompt] = useState<string | null>(null);
  const [pendingResearchTopic, setPendingResearchTopic] = useState<string | null>(null);
  const [personalProfile, setPersonalProfile] = useState<PersonalAiProfile>(() => loadPersonalProfile());
  const [personalizeOpen, setPersonalizeOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTopic, setHelpTopic] = useState<string | null>(null);
  const [pendingTradingTab, setPendingTradingTab] = useState<string | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved-local');
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark' | 'oled'>(initialLocal.theme);
  const [plan, setPlanState] = useState<PlanTier>('Free');
  const [serverTier, setServerTier] = useState<PlanKey>('Guest');
  const [serverIsAdmin, setServerIsAdmin] = useState<boolean>(false);
  const [isOwnerAdminFlag, setIsOwnerAdminFlag] = useState<boolean>(false);
  const [renewalDate, setRenewalDate] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>('trial');
  const [hasClaimedProvisionalPass, setHasClaimedProvisionalPass] = useState<boolean>(false);
  const [hasProvisionalPassActive, setHasProvisionalPassActive] = useState<boolean>(false);
  const [messagesUsed, setMessagesUsed] = useState<number>(initialLocal.messagesUsed);
  const [analysesUsed, setAnalysesUsed] = useState<number>(initialLocal.analysesUsed);
  const [myPaymentRequests, setMyPaymentRequests] = useState<PaymentRequestItem[]>([]);
  const [adminPaymentRequests, setAdminPaymentRequests] = useState<PaymentRequestItem[]>([]);
  const [adminAccessCodes, setAdminAccessCodes] = useState<AccessCodeItem[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminMemberItem[]>([]);

  const [conversations, setConversations] = useState<ConversationThread[]>(initialLocal.conversations);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>(initialLocal.workflows);
  const [trades, setTrades] = useState<PaperTradeRecord[]>(initialLocal.trades);
  const [projects, setProjects] = useState<SavedArtifactItem[]>(initialLocal.projects);
  const [analysisCalls, setAnalysisCalls] = useState<TrackCallRecord[]>(() => loadLocalTrackCalls());

  const isLocalOwnerAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL
  );
  const isAdmin = isLocalOwnerAdmin || serverIsAdmin;
  const isOwnerAdmin = isLocalOwnerAdmin || isOwnerAdminFlag;

  // Sync theme to document.documentElement (light / dark / OLED black)
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'oled') {
      root.classList.add('dark', 'oled');
    } else if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('oled');
    } else {
      root.classList.remove('dark', 'oled');
    }
  }, [theme]);

  // Always mirror workspace state to localStorage (scoped per uid when signed in)
  // so users never lose chats, trades, workflows, or briefs even offline.
  useEffect(() => {
    try {
      const storageKey = user ? getUserCacheKey(user.uid) : LOCAL_STORAGE_KEY;
      const snap: LocalStorageSnapshot = {
        theme,
        messagesUsed,
        analysesUsed,
        conversations: conversations.slice(0, 50),
        workflows: workflows.slice(0, 50),
        trades: trades.slice(0, 200),
        projects: projects.slice(0, 50),
      };
      localStorage.setItem(storageKey, JSON.stringify(snap));
      setLastSavedLabel(nowTimeLabel());
      if (!user) {
        setSaveStatus('saved-local');
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [user, theme, messagesUsed, analysesUsed, conversations, workflows, trades, projects]);

  useEffect(() => {
    saveLocalTrackCalls(analysisCalls);
  }, [analysisCalls]);

  const loadAdminConsoleData = useCallback(async () => {
    if (!user || !user.emailVerified || user.email?.toLowerCase() !== ADMIN_EMAIL) {
      return;
    }
    try {
      const reqQ = query(
        collection(db, 'paymentRequests'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const reqSnap = await getDocs(reqQ);
      setAdminPaymentRequests(
        reqSnap.docs.map((d) => {
          const data = d.data();
          const normPlan = normalizePlanTier(String(data.plan || 'Standard'));
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            userEmail: String(data.userEmail || ''),
            userName: String(data.userName || ''),
            plan: (normPlan === 'Free' ? 'Standard' : normPlan) as PaidPlanTier,
            amountUsd: Number(data.amountUsd || 0),
            paymentMethod: 'venmo',
            venmoHandle: String(data.venmoHandle || ''),
            referenceCode: String(data.referenceCode || ''),
            status: (data.status as PaymentRequestItem['status']) || 'pending',
            createdAtLabel: 'Submitted',
          };
        })
      );

      const codeQ = query(
        collection(db, 'accessCodes'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const codeSnap = await getDocs(codeQ);
      setAdminAccessCodes(
        codeSnap.docs.map((d) => {
          const data = d.data();
          const normPlan = normalizePlanTier(String(data.plan || 'Standard'));
          return {
            id: d.id,
            codeHint: String(data.codeHint || ''),
            plan: (normPlan === 'Free' ? 'Standard' : normPlan) as PaidPlanTier,
            source: (data.source as AccessCodeItem['source']) || 'venmo',
            status: (data.status as AccessCodeItem['status']) || 'active',
            redeemedEmail: data.redeemedEmail ? String(data.redeemedEmail) : undefined,
          };
        })
      );

      const usersQ = query(collection(db, 'users'), limit(100));
      const usersSnap = await getDocs(usersQ);
      setAdminUsers(
        usersSnap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            displayName: String(data.displayName || 'BRIVS Member'),
            email: String(data.email || ''),
            plan: normalizePlanTier(typeof data.plan === 'string' ? data.plan : 'Free'),
            subscriptionStatus: (data.subscriptionStatus as SubscriptionStatus) || 'trial',
            renewsAt: typeof data.renewsAt === 'string' ? data.renewsAt : null,
            messagesUsed: Number(data.messagesUsed || 0),
            analysesUsed: Number(data.analysesUsed || 0),
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
    }
  }, [user]);

  // Load Firestore data when signed in
  const loadFirestoreWorkspace = useCallback(async (signedInUser: User) => {
    if (!signedInUser.emailVerified) return;
    setIsSyncing(true);
    const uid = signedInUser.uid;
    const isAdminAccount =
      Boolean(signedInUser.email && signedInUser.email.toLowerCase() === ADMIN_EMAIL);

    try {
      const userDocRef = doc(db, 'users', uid);
      let userSnap;
      try {
        userSnap = await getDoc(userDocRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }

      let profileData: Record<string, unknown> | null = null;
      if (!userSnap.exists()) {
        const displayName = sanitizeText(signedInUser.displayName || 'Brivs Member', 120);
        const email = sanitizeText(signedInUser.email || 'user@example.com', 200);
        const initialPlan: PlanTier = isAdminAccount ? 'Ultimate' : 'Free';
        const initialStatus: SubscriptionStatus = isAdminAccount ? 'active' : 'trial';
        try {
          await setDoc(userDocRef, {
            uid,
            displayName,
            email,
            plan: initialPlan,
            subscriptionStatus: initialStatus,
            theme,
            messagesUsed: 0,
            analysesUsed: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setPlanState(initialPlan);
          setSubscriptionStatus(initialStatus);
          setHasClaimedProvisionalPass(false);
          setHasProvisionalPassActive(false);
          setMessagesUsed(0);
          setAnalysesUsed(0);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
        }
      } else {
        profileData = userSnap.data() as Record<string, unknown>;
        setHasClaimedProvisionalPass(Boolean(profileData.pendingRequestId));
        if (profileData.theme === 'dark' || profileData.theme === 'light' || profileData.theme === 'oled') {
          setTheme(profileData.theme);
        }
        if (typeof profileData.messagesUsed === 'number') setMessagesUsed(profileData.messagesUsed);
        if (typeof profileData.analysesUsed === 'number') setAnalysesUsed(profileData.analysesUsed);
      }

      // Load user's Venmo payment requests and resolve active vs 24h provisional pass status
      let loadedRequests: PaymentRequestItem[] = [];
      let activePendingCreatedAtMs: number | null = null;
      let activePendingStatus: string | undefined;
      try {
        const myReqQ = query(
          collection(db, 'paymentRequests'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(10)
        );
        const myReqSnap = await getDocs(myReqQ);
        const pendingIdFromProfile =
          profileData && typeof profileData.pendingRequestId === 'string'
            ? profileData.pendingRequestId
            : undefined;
        loadedRequests = myReqSnap.docs.map((d) => {
          const data = d.data();
          if (pendingIdFromProfile && d.id === pendingIdFromProfile) {
            activePendingStatus = String(data.status || '');
            const ts = data.createdAt as { toMillis?: () => number } | undefined;
            if (ts && typeof ts.toMillis === 'function') {
              activePendingCreatedAtMs = ts.toMillis();
            }
          }
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            userEmail: String(data.userEmail || ''),
            userName: String(data.userName || ''),
            plan: (normalizePlanTier(String(data.plan || 'Standard')) === 'Free'
              ? 'Standard'
              : normalizePlanTier(String(data.plan || 'Standard'))) as PaidPlanTier,
            amountUsd: Number(data.amountUsd || 0),
            paymentMethod: 'venmo',
            venmoHandle: String(data.venmoHandle || ''),
            referenceCode: String(data.referenceCode || ''),
            status: (data.status as PaymentRequestItem['status']) || 'pending',
            createdAtLabel: 'Submitted',
          };
        });
        setMyPaymentRequests(loadedRequests);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'paymentRequests');
      }

      if (profileData) {
        const normalizedProfPlan = normalizePlanTier(
          typeof profileData.plan === 'string' ? profileData.plan : 'Free'
        );
        const profSub = typeof profileData.subscriptionStatus === 'string' ? profileData.subscriptionStatus : 'trial';
        const isValidPaid = PLAN_CATALOG.some((p) => p.tier === normalizedProfPlan);

        if (typeof profileData.renewsAt === 'string' && profileData.renewsAt.trim()) {
          setRenewalDate(profileData.renewsAt);
        } else if (profSub === 'active' && isValidPaid) {
          setRenewalDate(computeDefaultRenewalIso(normalizedProfPlan));
        } else {
          setRenewalDate(null);
        }
        setBillingCycle('monthly');

        if (isAdminAccount) {
          setPlanState('Ultimate');
          setServerTier('Admin');
          setSubscriptionStatus('active');
          setHasProvisionalPassActive(false);
        } else if (profSub === 'active' && isValidPaid) {
          setPlanState(normalizedProfPlan);
          setServerTier(normalizedProfPlan);
          setSubscriptionStatus('active');
          setHasProvisionalPassActive(false);
        } else if (
          profSub === 'pending' &&
          isValidPaid &&
          activePendingStatus === 'pending' &&
          activePendingCreatedAtMs !== null &&
          Date.now() - activePendingCreatedAtMs <= PROVISIONAL_PASS_HOURS * 60 * 60 * 1000
        ) {
          setPlanState(normalizedProfPlan);
          setServerTier(normalizedProfPlan);
          setSubscriptionStatus('pending');
          setHasProvisionalPassActive(true);
        } else {
          setPlanState('Free');
          setServerTier('Free');
          setSubscriptionStatus(profSub === 'pending' ? 'pending' : 'trial');
          setHasProvisionalPassActive(false);
        }
      }

      const guestSnapshot = loadLocalSnapshot();
      const userCache = loadCachedSnapshot(getUserCacheKey(uid));
      let hadSyncIssue = false;

      // Load conversations (merging any guest/cached threads so nothing is lost on sign-in)
      try {
        const convQ = query(
          collection(db, 'conversations'),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(25)
        );
        const convSnap = await getDocs(convQ);
        const loadedConvs: ConversationThread[] = [];
        for (const cDoc of convSnap.docs) {
          const data = cDoc.data();
          const msgQ = query(
            collection(db, 'conversations', cDoc.id, 'messages'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'asc'),
            limit(60)
          );
          const msgSnap = await getDocs(msgQ);
          const msgs: ChatTurn[] = msgSnap.docs.map((m) => {
            const md = m.data();
            return {
              id: m.id,
              role: md.role === 'assistant' ? 'assistant' : 'user',
              content: String(md.content || ''),
              createdAtLabel: 'Saved',
            };
          });
          loadedConvs.push({
            id: cDoc.id,
            title: String(data.title || 'Conversation'),
            mode: (data.mode as ConversationThread['mode']) || 'chat',
            preview: String(data.preview || ''),
            messageCount: Number(data.messageCount || msgs.length),
            messages: msgs,
          });
        }
        const mergedConvs = mergeById(
          loadedConvs,
          mergeById(userCache?.conversations ?? [], guestSnapshot.conversations)
        );
        setConversations(mergedConvs);
        setActiveConversationId((prev) =>
          prev && mergedConvs.some((c) => c.id === prev) ? prev : null
        );

        // Migrate any guest-only conversations to Firestore cleanly
        const existingIds = new Set(loadedConvs.map((c) => c.id));
        const toMigrate = mergedConvs.filter((c) => !existingIds.has(c.id) && c.messages.length > 0).slice(0, 10);
        for (const conv of toMigrate) {
          void setDoc(doc(db, 'conversations', conv.id), {
            ownerId: uid,
            title: sanitizeText(conv.title, 160),
            mode: conv.mode,
            preview: sanitizeText(conv.preview, 300),
            messageCount: conv.messages.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
            .then(async () => {
              for (const msg of conv.messages.slice(0, 40)) {
                await setDoc(doc(db, 'conversations', conv.id, 'messages', msg.id), {
                  ownerId: uid,
                  role: msg.role,
                  content: sanitizeText(msg.content, 25000),
                  createdAt: serverTimestamp(),
                });
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        console.warn('Conversation sync paused:', err);
        hadSyncIssue = true;
      }

      // Load workflows
      try {
        const wfQ = query(
          collection(db, 'workflows'),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(30)
        );
        const wfSnap = await getDocs(wfQ);
        if (!wfSnap.empty) {
          const cloudWfs: WorkflowItem[] = wfSnap.docs.map((wDoc) => {
            const d = wDoc.data();
            return {
              id: wDoc.id,
              title: String(d.title || ''),
              goal: String(d.goal || ''),
              category: String(d.category || 'Productivity'),
              steps: Array.isArray(d.steps) ? d.steps : [],
            };
          });
          setWorkflows(mergeById(cloudWfs, userCache?.workflows ?? []));
        } else {
          const initialWfs =
            guestSnapshot.workflows.length > 0 ? guestSnapshot.workflows : STARTER_WORKFLOWS;
          for (const starter of initialWfs.slice(0, 10)) {
            const newId = starter.id || makeId('wf');
            await setDoc(doc(db, 'workflows', newId), {
              ownerId: uid,
              title: sanitizeText(starter.title, 160),
              goal: sanitizeText(starter.goal, 500),
              category: sanitizeText(starter.category, 80),
              steps: starter.steps.slice(0, 20),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setWorkflows(initialWfs);
        }
      } catch (err) {
        console.warn('Workflow sync paused:', err);
        hadSyncIssue = true;
      }

      // Load paper trades (preserving non-demo guest trades created before sign-in)
      try {
        const tradeQ = query(
          collection(db, 'trades'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(50)
        );
        const tradeSnap = await getDocs(tradeQ);
        const cloudTrades: PaperTradeRecord[] = tradeSnap.docs.map((tDoc) => {
          const d = tDoc.data();
          return {
            id: tDoc.id,
            symbol: String(d.symbol || ''),
            direction: d.direction === 'Short' ? 'Short' : 'Long',
            entryPrice: Number(d.entryPrice || 0),
            exitPrice: Number(d.exitPrice || 0),
            quantity: Number(d.quantity || 0),
            pnl: Number(d.pnl || 0),
            setup: String(d.setup || ''),
            notes: String(d.notes || ''),
            tradeDate: String(d.tradeDate || ''),
          };
        });
        const realGuestTrades = guestSnapshot.trades.filter((t) => !isDemoTradeId(t.id));
        const mergedTrades = mergeById(
          cloudTrades,
          mergeById(userCache?.trades.filter((t) => !isDemoTradeId(t.id)) ?? [], realGuestTrades)
        );
        setTrades(mergedTrades);
        const cloudTradeIds = new Set(cloudTrades.map((t) => t.id));
        for (const tr of mergedTrades.filter((t) => !cloudTradeIds.has(t.id)).slice(0, 20)) {
          void setDoc(doc(db, 'trades', tr.id), {
            ownerId: uid,
            symbol: sanitizeText(tr.symbol.toUpperCase(), 20),
            direction: tr.direction,
            entryPrice: tr.entryPrice,
            exitPrice: tr.exitPrice,
            quantity: tr.quantity,
            pnl: tr.pnl,
            setup: sanitizeText(tr.setup, 120),
            notes: sanitizeText(tr.notes, 2000),
            tradeDate: sanitizeText(tr.tradeDate, 32),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch (err) {
        console.warn('Trade sync paused:', err);
        hadSyncIssue = true;
      }

      // Load saved projects/briefs
      try {
        const projQ = query(
          collection(db, 'projects'),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(30)
        );
        const projSnap = await getDocs(projQ);
        const cloudProjects: SavedArtifactItem[] = projSnap.docs.map((pDoc) => {
          const d = pDoc.data();
          return {
            id: pDoc.id,
            kind: (d.kind as SavedArtifactItem['kind']) || 'brand-project',
            title: String(d.title || ''),
            summary: String(d.summary || ''),
            content: String(d.content || ''),
            createdAtLabel: 'Saved to cloud',
          };
        });
        const mergedProjects = mergeById(
          cloudProjects,
          mergeById(userCache?.projects ?? [], guestSnapshot.projects)
        );
        setProjects(mergedProjects);
      } catch (err) {
        console.warn('Project sync paused:', err);
        hadSyncIssue = true;
      }

      // Load personal AI analysis track record calls (client-sorted to avoid composite index requirements)
      try {
        const callsQ = query(
          collection(db, 'analysisCalls'),
          where('ownerId', '==', uid),
          limit(120)
        );
        const callsSnap = await getDocs(callsQ);
        const cloudCalls: TrackCallRecord[] = callsSnap.docs.map((cDoc) => {
          const d = cDoc.data();
          const bias = d.bias === 'bullish' || d.bias === 'bearish' ? d.bias : 'neutral';
          const confidence = d.confidence === 'low' || d.confidence === 'high' ? d.confidence : 'medium';
          const outcome: TrackOutcome =
            d.outcome === 'hit' || d.outcome === 'miss' || d.outcome === 'neutral' ? d.outcome : 'pending';
          return {
            id: cDoc.id,
            symbol: String(d.symbol || ''),
            timeframe: String(d.timeframe || '1D'),
            analyzedAt: String(d.analyzedAt || ''),
            dataAsOf: String(d.dataAsOf || ''),
            entryClose: Number(d.entryClose || 0),
            bias,
            confidence,
            provider: String(d.provider || 'ai'),
            outcome,
            ...(typeof d.latestScoredPrice === 'number' && d.latestScoredPrice > 0
              ? { latestScoredPrice: d.latestScoredPrice }
              : {}),
            ...(typeof d.returnPctSince === 'number' ? { returnPctSince: d.returnPctSince } : {}),
            ...(typeof d.alignedReturnPct === 'number' ? { alignedReturnPct: d.alignedReturnPct } : {}),
            ...(typeof d.scoredAt === 'string' && d.scoredAt.length > 0 ? { scoredAt: d.scoredAt } : {}),
          };
        }).filter((c) => c.symbol.length > 0 && c.entryClose > 0);

        const localCalls = loadLocalTrackCalls();
        const mergedCalls = mergeById(cloudCalls, localCalls).sort((a, b) =>
          (b.analyzedAt || '').localeCompare(a.analyzedAt || '')
        );
        setAnalysisCalls(mergedCalls.slice(0, 200));

        // Migrate any local-only calls created while signed out to Firestore
        const existingCloudIds = new Set(cloudCalls.map((c) => c.id));
        for (const call of mergedCalls.filter((c) => !existingCloudIds.has(c.id)).slice(0, 15)) {
          const payload: Record<string, unknown> = {
            ownerId: uid,
            symbol: sanitizeText(call.symbol.toUpperCase(), 24),
            timeframe: sanitizeText(call.timeframe || '1D', 16),
            analyzedAt: sanitizeText(call.analyzedAt || new Date().toISOString(), 40),
            dataAsOf: sanitizeText(call.dataAsOf || new Date().toISOString().slice(0, 10), 40),
            entryClose: call.entryClose,
            bias: call.bias,
            confidence: call.confidence,
            provider: sanitizeText(call.provider || 'ai', 40),
            outcome: call.outcome,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (typeof call.latestScoredPrice === 'number' && call.latestScoredPrice > 0) {
            payload.latestScoredPrice = call.latestScoredPrice;
          }
          if (typeof call.returnPctSince === 'number') {
            payload.returnPctSince = call.returnPctSince;
          }
          if (typeof call.alignedReturnPct === 'number') {
            payload.alignedReturnPct = call.alignedReturnPct;
          }
          if (typeof call.scoredAt === 'string' && call.scoredAt.length > 0) {
            payload.scoredAt = sanitizeText(call.scoredAt, 40);
          }
          void setDoc(doc(db, 'analysisCalls', call.id), payload).catch(() => {});
        }
      } catch (err) {
        console.warn('Analysis call sync paused:', err);
      }

      if (hadSyncIssue) {
        setSaveStatus('offline-saved');
        setSyncError('Showing locally saved workspace while cloud reconnects.');
      } else {
        setSyncError(null);
        setSaveStatus('synced');
      }
      setLastSavedLabel(nowTimeLabel());
    } finally {
      setIsSyncing(false);
    }
  }, [theme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void loadFirestoreWorkspace(firebaseUser).catch((e) => {
          console.error(e);
          setAuthError('Unable to load cloud workspace.');
        });
      }
    });
    return unsub;
  }, [loadFirestoreWorkspace]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const recordSecurityAttempt = useCallback(
    (params: {
      outcome: 'success' | 'failed' | 'blocked' | 'cancelled' | 'unauthorized_admin';
      method?: 'google' | 'admin_gate' | 'session';
      email?: string;
      reason?: string;
    }) => {
      void fetch('/api/security/login-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outcome: params.outcome,
          method: params.method || 'google',
          email: params.email || user?.email || '',
          reason: params.reason,
        }),
      }).catch(() => {});
    },
    [user?.email]
  );

  const signIn = async () => {
    setAuthError(null);
    try {
      const cred = await signInWithGoogle();
      recordSecurityAttempt({
        outcome: 'success',
        method: 'google',
        email: cred?.user?.email || '',
      });
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAuthError(formatted);
      const isCancelled = /popup.*closed|cancelled/i.test(formatted);
      recordSecurityAttempt({
        outcome: isCancelled ? 'cancelled' : 'failed',
        method: 'google',
        reason: formatted.slice(0, 140),
      });
    }
  };

  const refreshServerEntitlement = useCallback(async () => {
    try {
      const res = await authFetch('/api/billing/me');
      if (!res.ok) return;
      const data = (await res.json()) as {
        tier?: PlanKey;
        isAdmin?: boolean;
        isOwnerAdmin?: boolean;
        billingCycle?: 'monthly' | 'annual';
        renewalDate?: string | null;
        messagesUsed?: number;
        analysesUsed?: number;
      };
      if (!data?.tier) return;
      setServerTier(data.tier);
      setServerIsAdmin(Boolean(data.isAdmin));
      setIsOwnerAdminFlag(Boolean(data.isOwnerAdmin));
      if (data.billingCycle === 'annual' || data.billingCycle === 'monthly') {
        setBillingCycle(data.billingCycle);
      }
      if (typeof data.renewalDate === 'string' && data.renewalDate.trim()) {
        setRenewalDate(data.renewalDate);
      }
      if (data.tier === 'Admin' || data.isAdmin) {
        setPlanState('Ultimate');
        setSubscriptionStatus('active');
        setHasProvisionalPassActive(false);
      } else if (
        data.tier === 'Standard' ||
        data.tier === 'Pro' ||
        data.tier === 'Ultimate' ||
        data.tier === 'Team'
      ) {
        setPlanState(data.tier);
        setSubscriptionStatus('active');
        setHasProvisionalPassActive(false);
        if (data.tier === 'Team') setBillingCycle('monthly');
      }
      if (typeof data.messagesUsed === 'number') {
        setMessagesUsed((prev) => Math.max(prev, data.messagesUsed!));
      }
      if (typeof data.analysesUsed === 'number') {
        setAnalysesUsed((prev) => Math.max(prev, data.analysesUsed!));
      }
    } catch {
      // Keep local/Firestore entitlement when offline
    }
  }, []);

  // Reconcile server-verified entitlement (including Stripe paid plans & Admin) after auth loads
  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void refreshServerEntitlement();
    } else {
      setServerTier('Guest');
      setServerIsAdmin(false);
      setIsOwnerAdminFlag(false);
    }
  }, [authReady, user, refreshServerEntitlement]);

  // Preload admin analytics so the Creator Admin Toolbar stays live everywhere
  useEffect(() => {
    if (isAdmin) {
      void loadAdminConsoleData();
    }
  }, [isAdmin, loadAdminConsoleData]);

  const signOut = async () => {
    await signOutAccount();
    const local = loadLocalSnapshot();
    setPlanState('Free');
    setServerTier('Guest');
    setServerIsAdmin(false);
    setIsOwnerAdminFlag(false);
    setRenewalDate(null);
    setBillingCycle('monthly');
    setSubscriptionStatus('trial');
    setHasClaimedProvisionalPass(false);
    setHasProvisionalPassActive(false);
    setMyPaymentRequests([]);
    setAdminPaymentRequests([]);
    setAdminAccessCodes([]);
    setAdminUsers([]);
    setMessagesUsed(local.messagesUsed);
    setAnalysesUsed(local.analysesUsed);
    setConversations(local.conversations);
    setWorkflows(local.workflows);
    setTrades(local.trades);
    setProjects(local.projects);
    setActiveConversationId(null);
  };

  const toggleTheme = () => {
    const next: 'light' | 'dark' | 'oled' =
      theme === 'light' ? 'dark' : theme === 'dark' ? 'oled' : 'light';
    setTheme(next);
    if (user && user.emailVerified) {
      updateDoc(doc(db, 'users', user.uid), {
        theme: next,
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`));
    }
  };

  // Server increments Firestore usage via Bearer token for signed-in users;
  // local React state mirrors immediately so meters update live.
  const incrementUsage = async (kind: 'message' | 'analysis') => {
    if (kind === 'message') {
      setMessagesUsed((prev) => prev + 1);
    } else {
      setAnalysesUsed((prev) => prev + 1);
    }
  };

  const submitVenmoPaymentRequest = async (
    targetPlan: PaidPlanTier,
    venmoHandle: string,
    referenceCode: string
  ): Promise<{ requestId: string; provisionalUnlocked: boolean; notifiedChannels: string[] }> => {
    if (!user || !user.emailVerified) {
      throw new Error('Please sign in with Google first so we know which account to activate.');
    }
    const cleanHandle = sanitizeText(venmoHandle.replace(/^@+/, ''), 60);
    if (cleanHandle.length < 2) {
      throw new Error('Please enter your Venmo @username.');
    }
    const planDef = PLAN_CATALOG.find((p) => p.tier === targetPlan);
    if (!planDef) {
      throw new Error('Please select a valid plan.');
    }

    if (myPaymentRequests.some((r) => r.status === 'pending')) {
      throw new Error('You already have a pending approval request — we are reviewing it now.');
    }

    const reqId = makeId('pay');
    const cleanRef = sanitizeText(referenceCode.toUpperCase(), 32);
    const formattedHandle = `@${cleanHandle}`;
    const canGrantProvisional =
      !isAdmin && !hasClaimedProvisionalPass && subscriptionStatus === 'trial';

    try {
      const reqRef = doc(db, 'paymentRequests', reqId);
      const requestPayload = {
        ownerId: user.uid,
        userEmail: sanitizeText(user.email || 'user@example.com', 200),
        userName: sanitizeText(user.displayName || 'BRIVS Member', 120),
        plan: targetPlan,
        amountUsd: planDef.priceUsd,
        paymentMethod: 'venmo' as const,
        venmoHandle: formattedHandle,
        referenceCode: cleanRef,
        status: 'pending' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (canGrantProvisional) {
        const batch = writeBatch(db);
        batch.set(reqRef, requestPayload);
        batch.update(doc(db, 'users', user.uid), {
          plan: targetPlan,
          subscriptionStatus: 'pending',
          pendingRequestId: reqId,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setPlanState(targetPlan);
        setSubscriptionStatus('pending');
        setHasClaimedProvisionalPass(true);
        setHasProvisionalPassActive(true);
      } else {
        await setDoc(reqRef, requestPayload);
      }

      setMyPaymentRequests((prev) => [
        {
          id: reqId,
          ownerId: user.uid,
          userEmail: user.email || '',
          userName: user.displayName || 'BRIVS Member',
          plan: targetPlan,
          amountUsd: planDef.priceUsd,
          paymentMethod: 'venmo',
          venmoHandle: formattedHandle,
          referenceCode: cleanRef,
          status: 'pending',
          createdAtLabel: 'Just now',
        },
        ...prev,
      ]);

      // Notify creator immediately via backend webhook/email if configured
      let notifiedChannels: string[] = [];
      try {
        const notifyRes = await authFetch('/api/billing/notify-venmo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: reqId,
            plan: targetPlan,
            amountUsd: planDef.priceUsd,
            venmoHandle: formattedHandle,
            referenceCode: cleanRef,
            provisionalActive: canGrantProvisional,
          }),
        });
        if (notifyRes.ok) {
          const data = (await notifyRes.json()) as { notifiedChannels?: string[] };
          if (Array.isArray(data.notifiedChannels)) {
            notifiedChannels = data.notifiedChannels;
          }
        }
      } catch {
        // Non-blocking creator alert
      }

      return {
        requestId: reqId,
        provisionalUnlocked: canGrantProvisional,
        notifiedChannels,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `paymentRequests/${reqId}`);
    }
  };

  const redeemAccessCode = async (rawCode: string): Promise<{ plan: PaidPlanTier }> => {
    if (!user || !user.emailVerified) {
      throw new Error('Please sign in with Google first before redeeming an access code.');
    }
    const cleaned = rawCode.trim().toUpperCase().replace(/\s+/g, '');
    if (cleaned.length < 6) {
      throw new Error('Please enter a valid access code.');
    }

    const codeHash = await hashAccessCode(cleaned);
    const codeRef = doc(db, 'accessCodes', codeHash);
    let snap;
    try {
      snap = await getDoc(codeRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `accessCodes/${codeHash}`);
    }

    if (!snap.exists()) {
      throw new Error('Access code not found. Double-check the characters and try again.');
    }

    const data = snap.data();
    if (data.status !== 'active') {
      throw new Error('This access code has already been redeemed or revoked.');
    }

    const rawGranted = normalizePlanTier(String(data.plan || 'Standard'));
    const grantedPlan = (rawGranted === 'Free' ? 'Standard' : rawGranted) as PaidPlanTier;
    const batch = writeBatch(db);

    batch.update(codeRef, {
      status: 'redeemed',
      redeemedBy: user.uid,
      redeemedEmail: sanitizeText(user.email || '', 200),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'users', user.uid), {
      plan: grantedPlan,
      subscriptionStatus: 'active',
      redeemedCodeId: codeHash,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      setPlanState(grantedPlan);
      setSubscriptionStatus('active');
      return { plan: grantedPlan };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `accessCodes/${codeHash}`);
    }
  };

  const adminApprovePayment = async (request: PaymentRequestItem) => {
    if (!isAdmin) return;
    const renewsAt = computeDefaultRenewalIso(request.plan);
    const batch = writeBatch(db);
    batch.update(doc(db, 'paymentRequests', request.id), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', request.ownerId), {
      plan: request.plan,
      subscriptionStatus: 'active',
      ...(renewsAt ? { renewsAt } : {}),
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      setAdminPaymentRequests((prev) =>
        prev.map((r) => (r.id === request.id ? { ...r, status: 'approved' } : r))
      );
      setAdminUsers((prev) =>
        prev.map((m) =>
          m.uid === request.ownerId
            ? { ...m, plan: request.plan, subscriptionStatus: 'active', renewsAt }
            : m
        )
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${request.id}`);
    }
  };

  const adminDeclinePayment = async (request: PaymentRequestItem) => {
    if (!isAdmin) return;
    const batch = writeBatch(db);
    batch.update(doc(db, 'paymentRequests', request.id), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', request.ownerId), {
      plan: 'Free',
      subscriptionStatus: 'trial',
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      setAdminPaymentRequests((prev) =>
        prev.map((r) => (r.id === request.id ? { ...r, status: 'declined' } : r))
      );
      setAdminUsers((prev) =>
        prev.map((m) =>
          m.uid === request.ownerId
            ? { ...m, plan: 'Free', subscriptionStatus: 'trial' }
            : m
        )
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${request.id}`);
    }
  };

  const adminSetUserPlan = async (
    userId: string,
    targetPlan: PlanTier,
    status: SubscriptionStatus,
    explicitRenewsAt?: string | null
  ) => {
    if (!isAdmin) return;
    const normPlan = normalizePlanTier(targetPlan);
    const renewsAt =
      explicitRenewsAt !== undefined
        ? explicitRenewsAt
        : status === 'active'
        ? computeDefaultRenewalIso(normPlan)
        : null;
    try {
      await updateDoc(doc(db, 'users', userId), {
        plan: normPlan,
        subscriptionStatus: status,
        ...(renewsAt ? { renewsAt } : {}),
        updatedAt: serverTimestamp(),
      });
      setAdminUsers((prev) =>
        prev.map((m) =>
          m.uid === userId
            ? { ...m, plan: normPlan, subscriptionStatus: status, renewsAt }
            : m
        )
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${userId}`);
    }
  };

  const adminGenerateAccessCodes = async (
    targetPlan: PaidPlanTier,
    source: 'venmo' | 'gift',
    count: number
  ): Promise<string[]> => {
    if (!isAdmin || !user) return [];
    const safeCount = Math.min(10, Math.max(1, count));
    const plaintextCodes: string[] = [];
    const batch = writeBatch(db);

    for (let i = 0; i < safeCount; i++) {
      const code = generateAccessCode(targetPlan);
      const codeHash = await hashAccessCode(code);
      const codeHint = maskAccessCode(code);
      plaintextCodes.push(code);

      batch.set(doc(db, 'accessCodes', codeHash), {
        codeHint,
        plan: targetPlan,
        source,
        status: 'active',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      await loadAdminConsoleData();
      return plaintextCodes;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'accessCodes');
    }
  };

  const adminRevokeAccessCode = async (codeId: string) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'accessCodes', codeId), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      setAdminAccessCodes((prev) =>
        prev.map((c) => (c.id === codeId ? { ...c, status: 'revoked' } : c))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `accessCodes/${codeId}`);
    }
  };

  const startNewConversation = () => {
    setActiveConversationId(null);
  };

  const launchChatWithPrompt = (prompt: string) => {
    setActiveConversationId(null);
    setPendingChatPrompt(prompt);
    setActiveView('chat');
  };

  const launchMakeWithIdea = (idea: string) => {
    setPendingMakeIdea(idea);
    setActiveView('make');
  };

  const launchImageWithPrompt = (prompt: string) => {
    setPendingImagePrompt(prompt);
    setActiveView('images');
  };

  const launchResearchWithTopic = (topic: string) => {
    setPendingResearchTopic(topic);
    setActiveView('research');
  };

  const openHelp = useCallback((topic?: string) => {
    setHelpTopic(topic ?? null);
    setHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    setHelpOpen(false);
  }, []);

  const updatePersonalProfile = (next: PersonalAiProfile) => {
    const clean: PersonalAiProfile = {
      replyStyle: next.replyStyle,
      focusContext: sanitizeText(next.focusContext, 400),
    };
    setPersonalProfile(clean);
    try {
      localStorage.setItem(PERSONAL_PROFILE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  };

  const saveConversationTurn = async (
    convId: string | null,
    userText: string,
    assistantText: string,
    mode: 'chat' | 'make' | 'research' | 'files' = 'chat'
  ): Promise<string> => {
    const targetId = convId || makeId('conv');
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userTurn: ChatTurn = {
      id: makeId('msg'),
      role: 'user',
      content: sanitizeText(userText, 25000),
      createdAtLabel: nowLabel,
    };
    const assistantTurn: ChatTurn = {
      id: makeId('msg'),
      role: 'assistant',
      content: sanitizeText(assistantText, 25000),
      createdAtLabel: nowLabel,
    };

    const existingConv = conversations.find((c) => c.id === targetId);
    const title = existingConv
      ? existingConv.title
      : sanitizeText(userText.replace(/\s+/g, ' '), 64) || 'New Conversation';
    const preview = sanitizeText(assistantText.replace(/\s+/g, ' '), 180);
    const updatedMessages = [...(existingConv?.messages ?? []), userTurn, assistantTurn];

    setConversations((prev) => {
      const nextThread: ConversationThread = {
        id: targetId,
        title,
        mode,
        preview,
        messageCount: updatedMessages.length,
        messages: updatedMessages,
      };
      return [nextThread, ...prev.filter((c) => c.id !== targetId)];
    });
    setActiveConversationId(targetId);

    if (user && user.emailVerified) {
      const uid = user.uid;
      const convRef = doc(db, 'conversations', targetId);
      setSaveStatus('saving');
      try {
        if (!existingConv) {
          await setDoc(convRef, {
            ownerId: uid,
            title: sanitizeText(title, 160),
            mode,
            preview: sanitizeText(preview, 300),
            messageCount: updatedMessages.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(convRef, {
            title: sanitizeText(title, 160),
            preview: sanitizeText(preview, 300),
            messageCount: updatedMessages.length,
            updatedAt: serverTimestamp(),
          });
        }

        await setDoc(doc(db, 'conversations', targetId, 'messages', userTurn.id), {
          ownerId: uid,
          role: 'user',
          content: userTurn.content,
          createdAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'conversations', targetId, 'messages', assistantTurn.id), {
          ownerId: uid,
          role: 'assistant',
          content: assistantTurn.content,
          createdAt: serverTimestamp(),
        });
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud chat save fallback to local cache:', err);
        setSaveStatus('offline-saved');
        setSyncError('Saved on this device. Cloud sync will resume automatically.');
      }
    } else {
      setSaveStatus('saved-local');
    }

    return targetId;
  };

  const deleteConversation = async (convId: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeConversationId === convId) {
      setActiveConversationId(null);
    }
    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await deleteDoc(doc(db, 'conversations', convId));
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud chat delete fallback:', err);
        setSaveStatus('offline-saved');
      }
    }
  };

  const saveWorkflow = async (workflow: WorkflowItem) => {
    const cleanSteps = workflow.steps.slice(0, 20).map((s) => ({
      id: sanitizeText(s.id, 64),
      title: sanitizeText(s.title, 240),
      done: Boolean(s.done),
      ...(s.note ? { note: sanitizeText(s.note, 1000) } : {}),
    }));
    const cleanWf: WorkflowItem = {
      ...workflow,
      id: sanitizeText(workflow.id || makeId('wf'), 128),
      title: sanitizeText(workflow.title, 160),
      goal: sanitizeText(workflow.goal, 500),
      category: sanitizeText(workflow.category, 80),
      steps: cleanSteps,
    };

    const exists = workflows.some((w) => w.id === cleanWf.id);
    setWorkflows((prev) => [cleanWf, ...prev.filter((w) => w.id !== cleanWf.id)]);

    if (user && user.emailVerified) {
      const uid = user.uid;
      const wfRef = doc(db, 'workflows', cleanWf.id);
      setSaveStatus('saving');
      try {
        if (!exists) {
          await setDoc(wfRef, {
            ownerId: uid,
            title: cleanWf.title,
            goal: cleanWf.goal,
            category: cleanWf.category,
            steps: cleanWf.steps,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(wfRef, {
            title: cleanWf.title,
            goal: cleanWf.goal,
            category: cleanWf.category,
            steps: cleanWf.steps,
            updatedAt: serverTimestamp(),
          });
        }
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud workflow save fallback:', err);
        setSaveStatus('offline-saved');
        setSyncError('Workflow saved locally. Cloud sync pending.');
      }
    }
  };

  const deleteWorkflow = async (id: string) => {
    setWorkflows((prev) => prev.filter((w) => w.id !== id));
    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await deleteDoc(doc(db, 'workflows', id));
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud workflow delete fallback:', err);
        setSaveStatus('offline-saved');
      }
    }
  };

  const addTrade = async (trade: PaperTradeRecord) => {
    const cleanTrade: PaperTradeRecord = {
      ...trade,
      id: sanitizeText(trade.id || makeId('trade'), 128),
      symbol: sanitizeText(trade.symbol.toUpperCase(), 20),
      setup: sanitizeText(trade.setup, 120),
      notes: sanitizeText(trade.notes, 2000),
      tradeDate: sanitizeText(trade.tradeDate, 32),
    };
    setTrades((prev) => [cleanTrade, ...prev]);

    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await setDoc(doc(db, 'trades', cleanTrade.id), {
          ownerId: user.uid,
          symbol: cleanTrade.symbol,
          direction: cleanTrade.direction,
          entryPrice: cleanTrade.entryPrice,
          exitPrice: cleanTrade.exitPrice,
          quantity: cleanTrade.quantity,
          pnl: cleanTrade.pnl,
          setup: cleanTrade.setup,
          notes: cleanTrade.notes,
          tradeDate: cleanTrade.tradeDate,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud trade save fallback:', err);
        setSaveStatus('offline-saved');
        setSyncError('Trade saved locally. Cloud sync pending.');
      }
    }
  };

  const deleteTrade = async (id: string) => {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await deleteDoc(doc(db, 'trades', id));
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud trade delete fallback:', err);
        setSaveStatus('offline-saved');
      }
    }
  };

  const saveArtifact = async (
    artifact: Omit<SavedArtifactItem, 'id' | 'createdAtLabel'>
  ): Promise<SavedArtifactItem> => {
    const item: SavedArtifactItem = {
      id: makeId('proj'),
      kind: artifact.kind,
      title: sanitizeText(artifact.title, 200),
      summary: sanitizeText(artifact.summary, 1000),
      content: sanitizeText(artifact.content, 30000),
      createdAtLabel: new Date().toLocaleDateString(),
    };
    setProjects((prev) => [item, ...prev]);

    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await setDoc(doc(db, 'projects', item.id), {
          ownerId: user.uid,
          kind: item.kind,
          title: item.title,
          summary: item.summary,
          content: item.content,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud brief save fallback:', err);
        setSaveStatus('offline-saved');
        setSyncError('Brief saved locally. Cloud sync pending.');
      }
    }
    return item;
  };

  const deleteArtifact = async (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        await deleteDoc(doc(db, 'projects', id));
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Cloud brief delete fallback:', err);
        setSaveStatus('offline-saved');
      }
    }
  };

  const logAnalysisCall = useCallback(
    async (call: Omit<TrackCallRecord, 'id' | 'outcome'>): Promise<TrackCallRecord> => {
      const safeEntry = Number(call.entryClose);
      const record: TrackCallRecord = {
        id: makeId('ac'),
        symbol: sanitizeText((call.symbol || '').trim().toUpperCase(), 24) || 'UNKNOWN',
        timeframe: sanitizeText((call.timeframe || '1D').trim(), 16) || '1D',
        analyzedAt: sanitizeText(call.analyzedAt || new Date().toISOString(), 40),
        dataAsOf: sanitizeText(call.dataAsOf || new Date().toISOString().slice(0, 10), 40),
        entryClose: Number.isFinite(safeEntry) && safeEntry > 0 ? safeEntry : 1,
        bias: call.bias === 'bullish' || call.bias === 'bearish' ? call.bias : 'neutral',
        confidence: call.confidence === 'low' || call.confidence === 'high' ? call.confidence : 'medium',
        provider: sanitizeText(call.provider || 'ai', 40) || 'ai',
        outcome: call.bias === 'neutral' ? 'neutral' : 'pending',
        ...(typeof call.latestScoredPrice === 'number' && call.latestScoredPrice > 0
          ? { latestScoredPrice: call.latestScoredPrice }
          : {}),
        ...(typeof call.returnPctSince === 'number' ? { returnPctSince: call.returnPctSince } : {}),
        ...(typeof call.alignedReturnPct === 'number' ? { alignedReturnPct: call.alignedReturnPct } : {}),
        ...(typeof call.scoredAt === 'string' && call.scoredAt.length > 0
          ? { scoredAt: sanitizeText(call.scoredAt, 40) }
          : {}),
      };

      setAnalysisCalls((prev) => [record, ...prev.filter((r) => r.id !== record.id)].slice(0, 200));

      if (user && user.emailVerified && Number.isFinite(safeEntry) && safeEntry > 0) {
        const docPayload: Record<string, unknown> = {
          ownerId: user.uid,
          symbol: record.symbol,
          timeframe: record.timeframe,
          analyzedAt: record.analyzedAt,
          dataAsOf: record.dataAsOf,
          entryClose: record.entryClose,
          bias: record.bias,
          confidence: record.confidence,
          provider: record.provider,
          outcome: record.outcome,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (typeof record.latestScoredPrice === 'number' && record.latestScoredPrice > 0) {
          docPayload.latestScoredPrice = record.latestScoredPrice;
        }
        if (typeof record.returnPctSince === 'number') {
          docPayload.returnPctSince = record.returnPctSince;
        }
        if (typeof record.alignedReturnPct === 'number') {
          docPayload.alignedReturnPct = record.alignedReturnPct;
        }
        if (typeof record.scoredAt === 'string' && record.scoredAt.length > 0) {
          docPayload.scoredAt = record.scoredAt;
        }
        try {
          await setDoc(doc(db, 'analysisCalls', record.id), docPayload);
        } catch (err) {
          console.warn('Cloud analysis call save fallback to local cache:', err);
        }
      }
      return record;
    },
    [user]
  );

  const applyTrackCallQuotes = useCallback(
    async (quotesBySymbol: Record<string, number>, minMovePct = 0.5): Promise<number> => {
      const updatedDocs: TrackCallRecord[] = [];
      setAnalysisCalls((prev) => {
        const scored = scoreCallsWithQuotes(prev, quotesBySymbol, minMovePct);
        for (let i = 0; i < scored.length; i++) {
          const before = prev[i];
          const after = scored[i];
          if (
            before &&
            after &&
            (before.latestScoredPrice !== after.latestScoredPrice ||
              before.outcome !== after.outcome ||
              before.returnPctSince !== after.returnPctSince)
          ) {
            updatedDocs.push(after);
          }
        }
        return scored;
      });

      if (user && user.emailVerified && updatedDocs.length > 0) {
        for (const rec of updatedDocs.slice(0, 30)) {
          const patch: Record<string, unknown> = {
            outcome: rec.outcome,
            updatedAt: serverTimestamp(),
          };
          if (typeof rec.latestScoredPrice === 'number' && rec.latestScoredPrice > 0) {
            patch.latestScoredPrice = rec.latestScoredPrice;
          }
          if (typeof rec.returnPctSince === 'number') {
            patch.returnPctSince = rec.returnPctSince;
          }
          if (typeof rec.alignedReturnPct === 'number') {
            patch.alignedReturnPct = rec.alignedReturnPct;
          }
          if (typeof rec.scoredAt === 'string' && rec.scoredAt.length > 0) {
            patch.scoredAt = sanitizeText(rec.scoredAt, 40);
          }
          void updateDoc(doc(db, 'analysisCalls', rec.id), patch).catch(() => {});
        }
      }
      return updatedDocs.length;
    },
    [user]
  );

  const EXTRA_BACKUP_KEYS = [
    'brivs_paper_account_v1',
    'brivs_chart_replay_stats_v1',
    'brivs_home_prefs_v1',
    'brivs_analysis_snapshots_v1',
    'brivs_trading_watchlist_v1',
  ];

  const exportBackupJson = () => {
    const localExtras: Record<string, string> = {};
    try {
      for (const k of EXTRA_BACKUP_KEYS) {
        const val = localStorage.getItem(k);
        if (val) localExtras[k] = val;
      }
    } catch {
      // Ignore storage read error
    }
    const payload = buildBackupPayload({
      theme,
      personalProfile,
      conversations,
      workflows,
      trades,
      projects,
      localExtras,
    });
    return JSON.stringify(payload, null, 2);
  };

  const importBackupJson = async (
    rawJson: string
  ): Promise<{ ok: true; summary: BackupSummary } | { ok: false; error: string }> => {
    const parsed = parseBackupJson(rawJson);
    if (!parsed.ok) return parsed;

    const mergedConvs = mergeById(parsed.payload.conversations, conversations);
    const mergedWfs = mergeById(parsed.payload.workflows, workflows);
    const mergedTrades = mergeById(parsed.payload.trades, trades);
    const mergedProjects = mergeById(parsed.payload.projects, projects);

    setTheme(parsed.payload.theme);
    updatePersonalProfile(parsed.payload.personalProfile);
    setConversations(mergedConvs);
    setActiveConversationId((prev) =>
      prev && mergedConvs.some((c) => c.id === prev) ? prev : null
    );
    setWorkflows(mergedWfs);
    setTrades(mergedTrades);
    setProjects(mergedProjects);

    if (parsed.payload.localExtras) {
      try {
        for (const [k, v] of Object.entries(parsed.payload.localExtras)) {
          if (EXTRA_BACKUP_KEYS.includes(k)) {
            localStorage.setItem(k, v);
          }
        }
      } catch {
        // Ignore storage write error
      }
    }

    if (user && user.emailVerified) {
      setSaveStatus('saving');
      try {
        const uid = user.uid;
        for (const conv of parsed.payload.conversations.slice(0, 15)) {
          await setDoc(doc(db, 'conversations', conv.id), {
            ownerId: uid,
            title: sanitizeText(conv.title, 160),
            mode: conv.mode,
            preview: sanitizeText(conv.preview, 300),
            messageCount: conv.messages.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          for (const msg of conv.messages.slice(0, 40)) {
            await setDoc(doc(db, 'conversations', conv.id, 'messages', msg.id), {
              ownerId: uid,
              role: msg.role,
              content: sanitizeText(msg.content, 25000),
              createdAt: serverTimestamp(),
            });
          }
        }
        for (const tr of parsed.payload.trades.filter((t) => !isDemoTradeId(t.id)).slice(0, 30)) {
          await setDoc(doc(db, 'trades', tr.id), {
            ownerId: uid,
            symbol: tr.symbol,
            direction: tr.direction,
            entryPrice: tr.entryPrice,
            exitPrice: tr.exitPrice,
            quantity: tr.quantity,
            pnl: tr.pnl,
            setup: tr.setup,
            notes: tr.notes,
            tradeDate: tr.tradeDate,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const wf of parsed.payload.workflows.slice(0, 20)) {
          await setDoc(doc(db, 'workflows', wf.id), {
            ownerId: uid,
            title: wf.title,
            goal: wf.goal,
            category: wf.category,
            steps: wf.steps,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const proj of parsed.payload.projects.slice(0, 20)) {
          await setDoc(doc(db, 'projects', proj.id), {
            ownerId: uid,
            kind: proj.kind,
            title: proj.title,
            summary: proj.summary,
            content: proj.content,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setSaveStatus('synced');
        setSyncError(null);
      } catch (err) {
        console.warn('Partial backup cloud sync:', err);
        setSaveStatus('offline-saved');
        setSyncError('Restored on this device. Some items will finish syncing when online.');
      }
    } else {
      setSaveStatus('saved-local');
    }

    return { ok: true, summary: parsed.summary };
  };

  return (
    <WorkspaceContext.Provider
      value={{
        activeView,
        setActiveView,
        pendingChatPrompt,
        setPendingChatPrompt,
        launchChatWithPrompt,
        pendingMakeIdea,
        setPendingMakeIdea,
        launchMakeWithIdea,
        pendingImagePrompt,
        setPendingImagePrompt,
        launchImageWithPrompt,
        pendingResearchTopic,
        setPendingResearchTopic,
        launchResearchWithTopic,
        personalProfile,
        updatePersonalProfile,
        personalizeOpen,
        setPersonalizeOpen,
        helpOpen,
        helpTopic,
        openHelp,
        closeHelp,
        pendingTradingTab,
        setPendingTradingTab,
        saveStatus,
        lastSavedLabel,
        syncError,
        backupOpen,
        setBackupOpen,
        exportBackupJson,
        importBackupJson,
        user,
        isAdmin,
        isOwnerAdmin,
        authReady,
        isSyncing,
        authError,
        clearAuthError,
        signIn,
        signOut,
        recordSecurityAttempt,
        theme,
        toggleTheme,
        plan,
        serverTier,
        subscriptionStatus,
        renewalDate,
        billingCycle,
        messagesUsed,
        analysesUsed,
        incrementUsage,
        refreshServerEntitlement,
        myPaymentRequests,
        hasProvisionalPassActive,
        submitVenmoPaymentRequest,
        redeemAccessCode,
        adminPaymentRequests,
        adminAccessCodes,
        adminUsers,
        loadAdminConsoleData,
        adminApprovePayment,
        adminDeclinePayment,
        adminSetUserPlan,
        adminGenerateAccessCodes,
        adminRevokeAccessCode,
        conversations,
        activeConversationId,
        setActiveConversationId,
        startNewConversation,
        saveConversationTurn,
        deleteConversation,
        workflows,
        saveWorkflow,
        deleteWorkflow,
        trades,
        addTrade,
        deleteTrade,
        projects,
        saveArtifact,
        deleteArtifact,
        analysisCalls,
        logAnalysisCall,
        applyTrackCallQuotes,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
