/**
 * The shapes the server actually sends. These mirror server/src/model.js —
 * changing one without the other is the usual way this app breaks.
 */

export type TaskTag =
  | "Technical" | "Creative" | "Manual" | "Tutoring"
  | "Consultation" | "Delivery" | "Household" | "Other";

export type TaskStatus =
  | "open" | "assigned" | "in_progress" | "awaiting_payment" | "completed" | "cancelled";

export type WorkMode = "online" | "in_person" | "hybrid";
export type Urgency = "flexible" | "soon" | "urgent";
export type Role = "poster" | "acceptor" | "both";
export type VerificationStatus =
  | "not_required" | "details_required" | "pending" | "approved" | "rejected";

export type MilestoneStatus = "pending" | "submitted" | "approved" | "rejected";

export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string | null;
  /** Always true on anything the server hands back — exact fixes never leave it. */
  approximate?: boolean;
  accuracyM?: number;
}

export interface Attachment {
  id: string;
  url: string;
  name: string;
  size: number;
  kind: "image" | "video" | "document";
}

export interface Licence {
  id: string;
  title: string;
  fileUrl: string;
  verified: boolean;
}

export interface SocialLinks {
  linkedin?: string | null;
  instagram?: string | null;
  facebook?: string | null;
  website?: string | null;
}

/** Someone else, as you're allowed to see them. */
export interface PublicUser {
  id: string;
  username: string;
  name: string;
  initials: string;
  avatarUrl: string | null;
  role: Role | null;
  headline: string | null;
  bio: string | null;
  skills: string[];
  interests: string[];
  qualification: string | null;
  aadhaarMasked: string | null;
  verified: boolean;
  verificationStatus: VerificationStatus;
  licences: Licence[];
  links: SocialLinks;
  rating: number;
  reviewCount: number;
  completedTasks: number;
  strikes: number;
  banned: boolean;
  hourlyRate: number | null;
  availability: "available" | "busy" | "offline";
  location: GeoPoint | null;
  distanceKm: number | null;
  distanceLabel: string | null;
  createdAt: string;
}

/** Your own account, including the parts nobody else sees. */
export interface Account {
  id: string;
  phone: string;
  username: string;
  name: string;
  email: string;
  initials: string;
  role: Role | null;
  isAdmin: boolean;
  headline: string | null;
  bio: string | null;
  skills: string[];
  interests: string[];
  links: SocialLinks;
  hourlyRate: number | null;
  availability: "available" | "busy" | "offline";
  avatarUrl: string | null;
  location: (GeoPoint & { updatedAt?: string }) | null;
  shareLocation: boolean;
  verification: {
    status: VerificationStatus;
    fullName?: string;
    qualification?: string;
    aadhaar?: string;
    experience?: string;
    licences: Licence[];
    submittedAt?: string | null;
    reviewedAt?: string | null;
    adminNote?: string | null;
  };
  rating: number;
  reviewCount: number;
  completedTasks: number;
  strikes: number;
  strikeLog: { id: string; reason: string; fine: number; at: string }[];
  latePenalties: number;
  finesOwed: number;
  walletBalance: number;
  banned: boolean;
  preferences?: Record<string, boolean>;
  createdAt: string;
}

export interface ProofSubmission {
  id: string;
  note: string;
  meetingLink: string | null;
  files: Attachment[];
  submittedAt: string;
  late: boolean;
}

/** One segment of the progress status bar. */
export interface Milestone {
  id: string;
  order: number;
  title: string;
  description: string;
  durationHours: number;
  dueAt: string | null;
  amount: number | null;
  status: MilestoneStatus;
  proofs: ProofSubmission[];
  submittedAt: string | null;
  approvedAt: string | null;
  rejectionNote: string | null;
  rejections: number;
  amendRequest: { note: string; suggestedHours: number | null; at: string } | null;
  /** Computed server-side on every read. */
  overdue: boolean;
  hoursRemaining: number | null;
}

export interface TaskApplication {
  id: string;
  taskId: string;
  userId: string;
  message: string;
  quote: number | null;
  status: "pending" | "accepted" | "declined" | "closed";
  createdAt: string;
  user?: PublicUser;
}

export interface Task {
  id: string;
  posterId: string;
  acceptorId: string | null;
  conversationId: string | null;
  title: string;
  description: string;
  tag: TaskTag;
  skills: string[];
  budget: number;
  currency: string;
  location: GeoPoint | null;
  dueDate: string;
  workMode: WorkMode;
  urgency: Urgency;
  status: TaskStatus;
  milestones: Milestone[];
  milestonesAgreed: boolean;
  escrow: { funded: boolean; amount: number; fundedAt?: string; releasedAt: string | null };
  views: number;
  createdAt: string;
  completedAt?: string;

  // Projected for the viewer
  poster: PublicUser | null;
  acceptor: PublicUser | null;
  applicationCount: number;
  applications?: TaskApplication[];
  viewerHasApplied: boolean;
  isOwner: boolean;
  isAcceptor: boolean;
  distanceKm: number | null;
  distanceLabel: string | null;
  progress: number;
  lateCount: number;
  overdueCount: number;
  canReportLate: boolean;
  canMarkNotApproved: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string | null;
  senderName?: string;
  kind: "text" | "media" | "proof" | "system";
  body: string;
  attachments?: Attachment[];
  meta?: { taskId?: string; milestoneId?: string; milestoneTitle?: string; meetingLink?: string | null };
  createdAt: string;
  isOwn?: boolean;
}

export interface Conversation {
  id: string;
  taskId: string | null;
  taskTitle: string;
  taskStatus: TaskStatus | null;
  with: PublicUser | null;
  lastMessage: string;
  lastMessageAt: string;
  unread: number;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  taskId: string | null;
  conversationId: string | null;
  read: boolean;
  createdAt: string;
}

export interface WalletTransaction {
  id: string;
  type: "topup" | "escrow_hold" | "payout" | "fine" | "listing_fee";
  amount: number;
  balanceAfter: number;
  taskId: string | null;
  note: string;
  createdAt: string;
}

export interface Review {
  id: string;
  taskId: string;
  taskTitle: string;
  reviewerId: string;
  reviewerName: string;
  revieweeId: string;
  stars: number;
  comment: string;
  createdAt: string;
}

export interface Team {
  id: string;
  ownerId: string;
  name: string;
  kind: "team" | "company";
  tagline: string;
  about: string;
  skills: string[];
  members: { name: string; role: string }[];
  rate: number | null;
  logoUrl: string | null;
  contactPhone: string;
  rating: number;
  hires: number;
  distanceKm: number | null;
  owner?: PublicUser;
  createdAt: string;
}

export interface Report {
  id: string;
  kind: "too_late" | "scam";
  taskId: string;
  reporterId: string;
  accusedId: string;
  reason: string;
  status: "open" | "actioned" | "resolved";
  outcome: string | null;
  createdAt: string;
  reporter?: PublicUser;
  accused?: PublicUser;
  task?: { id: string; title: string } | null;
}
