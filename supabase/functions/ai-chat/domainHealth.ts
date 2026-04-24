// Health & Wellness cluster: telemedicine, fitness, mental_health, pharmacy, period_tracker.

import type { DomainProfile } from "./domainTypes.ts";

export const HEALTH_PROFILES = {
  telemedicine: {
    name: "Telemedicine / Doctor App",
    referenceApps: "Maya, Praava Health, Telenor Health, Practo",
    palette: "Clinical trust: teal #0D9488 or blue #2563EB. White #FFFFFF cards on #F0F9FF. Green #16A34A for available doctors. Red #DC2626 for urgent.",
    heroPattern: "Symptom checker or 'Find a Doctor' search. Specialty categories: General, Cardiologist, Gynecologist, Dermatologist (horizontal scroll with icons). Featured doctor cards. Upcoming appointment banner.",
    cardPattern: "Doctor card: avatar circle | Dr. Name font-semibold | Specialty text-sm | Rating ★4.8 | Experience 12 years | ৳500/consultation | Available (green) | 'Book Now' button.",
    mockData: "Doctors: Dr. Rahman (Cardiologist, ★4.9, 15yr, ৳800), Dr. Fatema (Gynecologist, ★4.7, 10yr, ৳600), Dr. Karim (General, ★4.5, 8yr, ৳400). Appointment: Tomorrow 3:00 PM.",
    icons: "Stethoscope, Heart, Calendar, Video, Phone, User, Activity, Pill, Clock",
  },

  fitness: {
    name: "Fitness / Workout App",
    referenceApps: "Nike Training, Fitbit, Strava, Strong, 7 Minute Workout",
    palette: "Energetic: electric blue #2563EB or neon green #16A34A on dark #0F172A. Progress bars and rings in bright accent. Calories: orange #EA580C. Completed: green.",
    heroPattern: "Daily summary: Steps ring (6,240/10,000) + Calories burned + Active minutes. 'Today's Workout' card with exercise name + duration. Streak count (🔥 7 days).",
    cardPattern: "Exercise card: exercise name font-semibold | sets × reps or duration | muscle group badge | difficulty (Beginner/Intermediate) | demonstration colored placeholder. Set row: set number | weight + reps | completion checkbox.",
    mockData: "Workouts: Push Day (Chest, Triceps, Shoulders), Pull Day (Back, Biceps). Exercises: Bench Press 3×10, Push-up 3×15. Steps: 6,240. Calories: 450 kcal burned.",
    icons: "Activity, Flame, Dumbbell, Timer, TrendingUp, Target, Zap, Heart",
  },

  mental_health: {
    name: "Mental Health / Meditation App",
    referenceApps: "Headspace, Calm, Wysa, BetterHelp",
    palette: "Calming: deep lavender #7C3AED or soft teal #0D9488. Dark night-sky #0D1117 or soft cream #FAFAF5. Gentle gradients. No harsh contrasts. Soft rounded everything.",
    heroPattern: "Daily check-in: 'How are you feeling?' with mood emoji selector (😔😐😊😄🤩). Breathing exercise animated circle (expand/contract). Quote of the day card.",
    cardPattern: "Meditation session: calming gradient background | title (Morning Calm, Sleep Story) | duration | category badge. Mood log: date | mood emoji | note preview | streak badge.",
    mockData: "Sessions: Morning Meditation 10min, Sleep Story 20min, Anxiety Relief 15min, Focus 12min. Mood streak: 7 days. Today: Feeling Good 😊. 6-8 sessions.",
    icons: "Moon, Sun, Wind, Heart, Volume2, Timer, Smile, Star",
  },

  pharmacy: {
    name: "Online Pharmacy App",
    referenceApps: "Shastho, Praava Pharmacy, 1mg, Netmeds",
    palette: "Medical green #16A34A or blue #2563EB. White clean cards. Red for prescription-only items. Stock: green=In Stock, orange=Low, red=Out of Stock.",
    heroPattern: "Search medicines bar top. Upload Prescription button (camera icon). Category pills: Tablets, Syrups, Vitamins, Devices. 'Need it fast?' same-day delivery banner.",
    cardPattern: "Medicine card: pill icon | medicine name + generic name text-xs | strength (500mg) | manufacturer | price font-mono | stock badge | Add button. Prescription row: uploaded image thumb | doctor name | date | status.",
    mockData: "Medicines: Napa 500mg (৳5/strip), Seclo 20mg (৳8/strip), Vitamin C (৳120), Omeprazole (৳6). Cart: 3 items ৳450. Delivery: Tomorrow 10 AM.",
    icons: "Pill, Search, Camera, Truck, ShieldCheck, AlertCircle, Clock, Package",
  },

  period_tracker: {
    name: "Period / Cycle Tracker",
    referenceApps: "Flo, Clue, Period Tracker, Eve",
    palette: "Soft feminine: rose pink #FB7185 or mauve #C084FC primary. Soft cream #FFF1F2 background. Gradient calendar days. Fertile window: teal. Period: pink/red.",
    heroPattern: "Cycle calendar: month view with colored days (period=pink, fertile=teal, predicted=light pink). Center: 'X days until next period' or 'Day 3 of period'. Symptoms log today.",
    cardPattern: "Log entry: date | symptoms chips (Cramps, Mood, Flow) | notes text-xs. Cycle stats: average cycle 28 days | period length 5 days | last period date. Prediction card with next cycle date.",
    mockData: "Current: Day 3 of period. Cycle length: 28 days. Last period: Dec 15. Next predicted: Jan 12. Symptoms logged: Mild cramps, Mood swings, Heavy flow.",
    icons: "Calendar, Heart, Droplets, TrendingUp, Bell, Activity, Moon, Sun",
  },
} satisfies Record<string, DomainProfile>;
