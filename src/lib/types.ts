// Task Types
export type TaskCategory = 'Technical' | 'Creative' | 'Manual' | 'Tutoring' | 'Consultation';
export type TaskStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type WorkMode = 'online' | 'in_person' | 'hybrid';
export type Urgency = 'flexible' | 'soon' | 'urgent';

export interface Task {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  duration: string;
  budgetMin: number;
  budgetMax: number;
  location: string;
  workMode: WorkMode;
  skills: string[];
  urgency: Urgency;
  status: TaskStatus;
  createdAt: Date;
  responses: number;
  views: number;
  postedBy: string;
}

// Freelancer Types
export interface Freelancer {
  id: string;
  name: string;
  avatar: string;
  title: string;
  skills: string[];
  rating: number;
  reviewCount: number;
  hourlyRate: number;
  availability: 'available' | 'busy' | 'offline';
  location: string;
  completedTasks: number;
  bio: string;
}

// Message Types
export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  timestamp: Date;
  isOwn: boolean;
}

export interface Conversation {
  id: string;
  taskId: string;
  taskTitle: string;
  freelancerId: string;
  freelancerName: string;
  freelancerAvatar: string;
  lastMessage: string;
  lastMessageTime: Date;
  unreadCount: number;
  messages: Message[];
}
