// Shared types for the per-cluster domain profile files.
// Splitting designContext.ts (821 lines) into one file per industry cluster
// keeps each file scannable and makes adding new domains lower-risk.

export type Domain =
  // Finance
  | "fintech" | "banking" | "crypto" | "insurance" | "accounting" | "loan"
  // Food & Lifestyle
  | "food_delivery" | "recipe" | "grocery" | "diet_nutrition"
  // Shopping
  | "ecommerce" | "fashion" | "auction" | "rental"
  // Social & Communication
  | "social_media" | "messaging" | "dating" | "community_forum"
  // Health & Wellness
  | "telemedicine" | "fitness" | "mental_health" | "pharmacy" | "period_tracker"
  // Transport & Travel
  | "ride_hailing" | "travel_booking" | "hotel" | "flight"
  // Productivity & Tools
  | "todo_task" | "notes" | "calendar" | "habit_tracker" | "time_tracker" | "file_manager"
  // Entertainment
  | "music_streaming" | "video_streaming" | "podcast" | "ebook_reader" | "sports_live"
  // Gaming
  | "casual_game" | "quiz_trivia" | "word_game" | "strategy_game"
  // Education
  | "elearning" | "language_learning" | "kids_education" | "coding_learn"
  // Business & Professional
  | "crm" | "project_management" | "hr_payroll" | "inventory" | "pos"
  // News & Content
  | "news" | "blog_reader" | "job_board"
  // Smart Home & IoT
  | "smart_home" | "weather"
  // Utility
  | "qr_scanner" | "document_scanner" | "calculator_tool" | "unit_converter"
  // Generic fallback
  | "generic";

export interface DomainProfile {
  name: string;
  referenceApps: string;
  palette: string;
  heroPattern: string;
  cardPattern: string;
  mockData: string;
  icons: string;
}
