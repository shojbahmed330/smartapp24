// Productivity & Tools cluster: todo_task, notes, calendar, habit_tracker, time_tracker, file_manager.

import type { DomainProfile } from "./domainTypes.ts";

export const PRODUCTIVITY_PROFILES = {
  todo_task: {
    name: "Todo / Task Manager",
    referenceApps: "Todoist, Microsoft To Do, TickTick, Any.do",
    palette: "Focused: indigo #4F46E5 or teal #0D9488. White cards on #F8FAFC. Priority: red (High), orange (Medium), blue (Low). Completed: strikethrough + green check.",
    heroPattern: "Today summary: 'X tasks remaining' + progress bar (X/Y done). Overdue tasks red banner. Priority tasks pinned top. Add task FAB (+) button.",
    cardPattern: "Task row: checkbox circle | task title (strikethrough if done) | due date text-xs | priority dot colored | project label pill. Section headers: Today, Tomorrow, Upcoming (grouped).",
    mockData: "Tasks: 'Submit report' (Today, High), 'Call client' (Today, Medium), 'Team meeting' (Tomorrow 3PM), 'Review PR' (This week). 8-12 tasks across sections.",
    icons: "CheckCircle, Circle, Calendar, Flag, Plus, Tag, Clock, SlidersHorizontal",
  },

  notes: {
    name: "Notes / Journal App",
    referenceApps: "Notion, Bear, Obsidian Mobile, Google Keep",
    palette: "Clean minimal: warm cream #FFFBF5 or pure white. Primary: amber #D97706 or teal #0D9488. Cards with subtle left border in note color. Dark mode option #1A1A1A.",
    heroPattern: "Search bar. Category folders (Personal, Work, Ideas, Journal). Recent notes grid (2-col masonry). New Note FAB. Pinned notes row.",
    cardPattern: "Note card: colored left border | title font-semibold line-clamp-1 | preview text-sm text-gray-500 line-clamp-3 | date + word count text-xs | tag chips. Note editor: title large + body text comfortable font.",
    mockData: "Notes: 'Meeting Notes Dec 18' (Business, 245 words), 'Ideas for App' (Ideas, 89 words), 'Daily Journal' (Personal, 156 words). Tags: Work, Personal, Ideas.",
    icons: "FileText, Plus, Search, Tag, Bookmark, Star, Folder, Edit",
  },

  calendar: {
    name: "Calendar / Schedule App",
    referenceApps: "Google Calendar, Fantastical, Calendly",
    palette: "Clean blue #2563EB or purple #7C3AED. White calendar grid. Today: primary color circle. Events: colored dots/bars (work=blue, personal=green, health=red).",
    heroPattern: "Month calendar grid (7-col). Day cells with event dot indicators. Selected day event list below. Today's events count badge. Week view toggle.",
    cardPattern: "Event card: colored left bar | event name font-semibold | time range | location icon + place | attendees avatars (stacked circles). Day row in agenda: date left | events list right.",
    mockData: "Events: Team Standup (Daily 9AM, Work), Doctor Appointment (Jan 5 3PM, Health), Birthday Party (Jan 10 6PM, Personal), Project Deadline (Jan 15, Work). Month with 8-10 events spread.",
    icons: "Calendar, Clock, MapPin, Users, Plus, ChevronLeft, ChevronRight, Bell",
  },

  habit_tracker: {
    name: "Habit Tracker",
    referenceApps: "Habitica, Streaks, Loop Habit Tracker, Done",
    palette: "Motivating: vibrant purple #7C3AED or green #16A34A. Dark #0F1117. Streak fire 🔥 in orange. Completion: bright green. Missed: gray. Heatmap grid for history.",
    heroPattern: "Streak summary: total streak + longest streak. Today's habits list with completion status. Completion percentage ring. Weekly heatmap.",
    cardPattern: "Habit row: colored icon circle | habit name font-semibold | 🔥 streak count | today check button (tappable). Heatmap: 7×4 grid of colored squares (intensity = completion rate).",
    mockData: "Habits: Morning Meditation (🔥 23 days), Exercise (🔥 15 days), Read 20 pages (🔥 8 days), Drink 2L water (🔥 30 days). Today: 3/4 completed.",
    icons: "Flame, CheckCircle, Calendar, TrendingUp, Award, Target, Sun, Moon",
  },

  time_tracker: {
    name: "Time Tracker / Pomodoro",
    referenceApps: "Toggl, Clockify, Forest, Focus Keeper",
    palette: "Focused: deep slate #1E293B or dark #0F172A. Primary accent: tomato red #EF4444 (Pomodoro) or teal #0D9488. Timer display: large font-mono. Active: glowing primary.",
    heroPattern: "Large circular timer: font-mono massive text (25:00 countdown), Start/Pause/Reset buttons. Session label (Work/Short Break/Long Break). Pomodoro count dots.",
    cardPattern: "Time log row: project color dot | task name | duration font-mono | start-end time | date. Project summary: project name | total hours font-mono | progress bar for billable hours.",
    mockData: "Sessions: Development (2h 30m), Design Review (45m), Meetings (1h 15m). Total today: 4h 30m. Projects: Client App (12h), Internal (6h 45m).",
    icons: "Timer, Play, Pause, RotateCcw, Coffee, Target, BarChart2, Clock",
  },

  file_manager: {
    name: "File Manager App",
    referenceApps: "Files by Google, Solid Explorer, ES File Explorer",
    palette: "Clean utility: dark #1A1A2E or white #FFFFFF. Blue #2563EB for folders. File types: green (docs), red (PDF), orange (images), purple (audio), blue (video).",
    heroPattern: "Storage bar: used X GB of Y GB with colored breakdown (Photos, Apps, Files). Quick access: Downloads, Images, Videos, Documents (2x2 grid). Recent files list.",
    cardPattern: "File row: file type icon colored | filename font-medium | size text-xs | date modified text-xs | 3-dot menu. Folder card: folder icon yellow | folder name | item count | size.",
    mockData: "Storage: 12.4 GB of 32 GB used. Files: Report.pdf (2.3 MB), Project.zip (45 MB), Photo_Dec.jpg (3.1 MB). Folders: Downloads (234 items), Documents (89 items).",
    icons: "Folder, File, FileText, Image, Music, Video, Download, MoreVertical",
  },
} satisfies Record<string, DomainProfile>;
