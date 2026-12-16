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
import { auth, db, handleFirestoreError, OperationType, signInWithGoogle, signOutAccount } from '../firebase';
import { authFetch } from '../utils/apiClient';
import {
  ADMIN_EMAIL,
  generateAccessCode,
  hashAccessCode,
  maskAccessCode,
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
import type { PaperTradeRecord } from '../utils/tradingEngine';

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

export interface AdminUserItem {
  id: string;
  displayName: string;
  email: string;
  plan: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  messagesUsed: number;
  analysesUsed: number;
  createdAtLabel: string;
}

interface LocalStorageSnapshot {
  theme: 'light' | 'dark';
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

function loadLocalSnapshot(): LocalStorageSnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createDefaultSnapshot();
    const parsed = JSON.parse(raw) as Partial<LocalStorageSnapshot>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      messagesUsed: typeof parsed.messagesUsed === 'number' ? parsed.messagesUsed : 0,
      analysesUsed: typeof parsed.analysesUsed === 'number' ? parsed.analysesUsed : 0,
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      workflows: Array.isArray(parsed.workflows) && parsed.workflows.length > 0 ? parsed.workflows : STARTER_WORKFLOWS,
      trades: Array.isArray(parsed.trades) ? parsed.trades : DEFAULT_TRADES,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    };
  } catch {
    return createDefaultSnapshot();
  }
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

  user: User | null;
  isAdmin: boolean;
  authReady: boolean;
  isSyncing: boolean;
  authError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;

  theme: 'light' | 'dark';
  toggleTheme: () => void;

  plan: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  messagesUsed: number;
  analysesUsed: number;
  incrementUsage: (kind: 'message' | 'analysis') => Promise<void>;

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
  adminUsers: AdminUserItem[];
  loadAdminConsoleData: () => Promise<void>;
  adminSetUserPlan: (targetUserId: string, targetPlan: PlanTier) => Promise<void>;
  adminApprovePayment: (request: PaymentRequestItem) => Promise<void>;
  adminDeclinePayment: (request: PaymentRequestItem) => Promise<void>;
  adminGenerateAccessCodes: (
    plan: PaidPlanTier,
    source: 'fourthwall' | 'venmo' | 'gift',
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
        ['home', 'chat', 'make', 'images', 'hub', 'workflows', 'trading', 'research', 'files', 'copilot', 'plans'].includes(viewParam)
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
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(initialLocal.theme);
  const [plan, setPlanState] = useState<PlanTier>('Free');
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>('trial');
  const [hasClaimedProvisionalPass, setHasClaimedProvisionalPass] = useState<boolean>(false);
  const [hasProvisionalPassActive, setHasProvisionalPassActive] = useState<boolean>(false);
  const [messagesUsed, setMessagesUsed] = useState<number>(initialLocal.messagesUsed);
  const [analysesUsed, setAnalysesUsed] = useState<number>(initialLocal.analysesUsed);
  const [myPaymentRequests, setMyPaymentRequests] = useState<PaymentRequestItem[]>([]);
  const [adminPaymentRequests, setAdminPaymentRequests] = useState<PaymentRequestItem[]>([]);
  const [adminAccessCodes, setAdminAccessCodes] = useState<AccessCodeItem[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserItem[]>([]);

  const [conversations, setConversations] = useState<ConversationThread[]>(initialLocal.conversations);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    initialLocal.conversations[0]?.id ?? null
  );
  const [workflows, setWorkflows] = useState<WorkflowItem[]>(initialLocal.workflows);
  const [trades, setTrades] = useState<PaperTradeRecord[]>(initialLocal.trades);
  const [projects, setProjects] = useState<SavedArtifactItem[]>(initialLocal.projects);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL
  );

  // Sync theme to document.documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Persist local snapshot whenever guest state changes
  useEffect(() => {
    if (user) return;
    try {
      const snap: LocalStorageSnapshot = {
        theme,
        messagesUsed,
        analysesUsed,
        conversations: conversations.slice(0, 25),
        workflows: workflows.slice(0, 25),
        trades: trades.slice(0, 100),
        projects: projects.slice(0, 30),
      };
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snap));
    } catch {
      // Ignore storage quota errors
    }
  }, [user, theme, messagesUsed, analysesUsed, conversations, workflows, trades, projects]);

  const loadAdminConsoleData = useCallback(async () => {
    if (!user || !user.emailVerified || user.email?.toLowerCase() !== ADMIN_EMAIL) {
      return;
    }
    try {
      const reqQ = query(
        collection(db, 'paymentRequests'),
        orderBy('createdAt', 'desc'),
        limit(50)
      );
      const reqSnap = await getDocs(reqQ);
      setAdminPaymentRequests(
        reqSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            userEmail: String(data.userEmail || ''),
            userName: String(data.userName || ''),
            plan: (data.plan as PaidPlanTier) || 'Starter',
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
        limit(50)
      );
      const codeSnap = await getDocs(codeQ);
      setAdminAccessCodes(
        codeSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            codeHint: String(data.codeHint || ''),
            plan: (data.plan as PaidPlanTier) || 'Starter',
            source: (data.source as AccessCodeItem['source']) || 'fourthwall',
            status: (data.status as AccessCodeItem['status']) || 'active',
            redeemedEmail: data.redeemedEmail ? String(data.redeemedEmail) : undefined,
          };
        })
      );

      // Firestore rules already restrict listing user profiles to the verified creator admin.
      const usersQ = query(
        collection(db, 'users'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const usersSnap = await getDocs(usersQ);
      setAdminUsers(
        usersSnap.docs.map((d) => {
          const data = d.data();
          const createdAt = data.createdAt as { toDate?: () => Date } | undefined;
          const createdAtDate = createdAt && typeof createdAt.toDate === 'function'
            ? createdAt.toDate()
            : null;
          const rawPlan = typeof data.plan === 'string' ? data.plan : 'Free';
          const safePlan: PlanTier = ['Free', 'Starter', 'Pro', 'Ultimate'].includes(rawPlan)
            ? (rawPlan as PlanTier)
            : 'Free';
          const rawStatus = typeof data.subscriptionStatus === 'string'
            ? data.subscriptionStatus
            : 'trial';
          const safeStatus: SubscriptionStatus = ['trial', 'active', 'pending'].includes(rawStatus)
            ? (rawStatus as SubscriptionStatus)
            : 'trial';
          return {
            id: d.id,
            displayName: String(data.displayName || 'BRIVS Member'),
            email: String(data.email || ''),
            plan: safePlan,
            subscriptionStatus: safeStatus,
            messagesUsed: Number(data.messagesUsed || 0),
            analysesUsed: Number(data.analysesUsed || 0),
            createdAtLabel: createdAtDate ? createdAtDate.toLocaleDateString() : '—',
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
        if (profileData.theme === 'dark' || profileData.theme === 'light') {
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
            plan: (data.plan as PaidPlanTier) || 'Starter',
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
        const profPlan = typeof profileData.plan === 'string' ? profileData.plan : 'Free';
        const profSub = typeof profileData.subscriptionStatus === 'string' ? profileData.subscriptionStatus : 'trial';
        const isValidPaid = PLAN_CATALOG.some((p) => p.tier === profPlan);

        if (isAdminAccount) {
          setPlanState('Ultimate');
          setSubscriptionStatus('active');
          setHasProvisionalPassActive(false);
        } else if (profSub === 'active' && isValidPaid) {
          setPlanState(profPlan as PlanTier);
          setSubscriptionStatus('active');
          setHasProvisionalPassActive(false);
        } else if (
          profSub === 'pending' &&
          isValidPaid &&
          activePendingStatus === 'pending' &&
          activePendingCreatedAtMs !== null &&
          Date.now() - activePendingCreatedAtMs <= PROVISIONAL_PASS_HOURS * 60 * 60 * 1000
        ) {
          setPlanState(profPlan as PlanTier);
          setSubscriptionStatus('pending');
          setHasProvisionalPassActive(true);
        } else {
          setPlanState('Free');
          setSubscriptionStatus(profSub === 'pending' ? 'pending' : 'trial');
          setHasProvisionalPassActive(false);
        }
      }

      // Load conversations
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
        setConversations(loadedConvs);
        setActiveConversationId(loadedConvs[0]?.id ?? null);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'conversations');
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
          setWorkflows(
            wfSnap.docs.map((wDoc) => {
              const d = wDoc.data();
              return {
                id: wDoc.id,
                title: String(d.title || ''),
                goal: String(d.goal || ''),
                category: String(d.category || 'Productivity'),
                steps: Array.isArray(d.steps) ? d.steps : [],
              };
            })
          );
        } else {
          for (const starter of STARTER_WORKFLOWS) {
            const newId = makeId('wf');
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
          setWorkflows(STARTER_WORKFLOWS);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'workflows');
      }

      // Load paper trades
      try {
        const tradeQ = query(
          collection(db, 'trades'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(50)
        );
        const tradeSnap = await getDocs(tradeQ);
        setTrades(
          tradeSnap.docs.map((tDoc) => {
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
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'trades');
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
        setProjects(
          projSnap.docs.map((pDoc) => {
            const d = pDoc.data();
            return {
              id: pDoc.id,
              kind: (d.kind as SavedArtifactItem['kind']) || 'brand-project',
              title: String(d.title || ''),
              summary: String(d.summary || ''),
              content: String(d.content || ''),
              createdAtLabel: 'Saved to cloud',
            };
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'projects');
      }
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

  const signIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign in was cancelled or blocked.');
    }
  };

  const signOut = async () => {
    await signOutAccount();
    const local = loadLocalSnapshot();
    setPlanState('Free');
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
    setActiveConversationId(local.conversations[0]?.id ?? null);
  };

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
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

    const grantedPlan = (data.plan as PaidPlanTier) || 'Starter';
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

  const adminSetUserPlan = async (targetUserId: string, targetPlan: PlanTier): Promise<void> => {
    if (!isAdmin || !user || !targetUserId || targetUserId === user.uid) {
      throw new Error('You cannot change this account from the admin console.');
    }
    if (!['Free', 'Starter', 'Pro', 'Ultimate'].includes(targetPlan)) {
      throw new Error('Please choose a valid membership tier.');
    }
    const nextStatus: SubscriptionStatus = targetPlan === 'Free' ? 'trial' : 'active';
    try {
      await updateDoc(doc(db, 'users', targetUserId), {
        plan: targetPlan,
        subscriptionStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setAdminUsers((prev) => prev.map((item) =>
        item.id === targetUserId
          ? { ...item, plan: targetPlan, subscriptionStatus: nextStatus }
          : item
      ));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
      throw err;
    }
  };

  const adminApprovePayment = async (request: PaymentRequestItem) => {
    if (!isAdmin) return;
    const batch = writeBatch(db);
    batch.update(doc(db, 'paymentRequests', request.id), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', request.ownerId), {
      plan: request.plan,
      subscriptionStatus: 'active',
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      setAdminPaymentRequests((prev) =>
        prev.map((r) => (r.id === request.id ? { ...r, status: 'approved' } : r))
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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `paymentRequests/${request.id}`);
    }
  };

  const adminGenerateAccessCodes = async (
    targetPlan: PaidPlanTier,
    source: 'fourthwall' | 'venmo' | 'gift',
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
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `conversations/${targetId}`);
      }
    }

    return targetId;
  };

  const deleteConversation = async (convId: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeConversationId === convId) {
      setActiveConversationId(null);
    }
    if (user && user.emailVerified) {
      try {
        await deleteDoc(doc(db, 'conversations', convId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `conversations/${convId}`);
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
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `workflows/${cleanWf.id}`);
      }
    }
  };

  const deleteWorkflow = async (id: string) => {
    setWorkflows((prev) => prev.filter((w) => w.id !== id));
    if (user && user.emailVerified) {
      try {
        await deleteDoc(doc(db, 'workflows', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `workflows/${id}`);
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
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `trades/${cleanTrade.id}`);
      }
    }
  };

  const deleteTrade = async (id: string) => {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    if (user && user.emailVerified) {
      try {
        await deleteDoc(doc(db, 'trades', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `trades/${id}`);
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
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${item.id}`);
      }
    }
    return item;
  };

  const deleteArtifact = async (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (user && user.emailVerified) {
      try {
        await deleteDoc(doc(db, 'projects', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${id}`);
      }
    }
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
        user,
        isAdmin,
        authReady,
        isSyncing,
        authError,
        signIn,
        signOut,
        theme,
        toggleTheme,
        plan,
        subscriptionStatus,
        messagesUsed,
        analysesUsed,
        incrementUsage,
        myPaymentRequests,
        hasProvisionalPassActive,
        submitVenmoPaymentRequest,
        redeemAccessCode,
        adminPaymentRequests,
        adminAccessCodes,
        adminUsers,
        loadAdminConsoleData,
        adminSetUserPlan,
        adminApprovePayment,
        adminDeclinePayment,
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
