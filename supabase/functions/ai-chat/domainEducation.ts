// Education cluster: elearning, language_learning, kids_education, coding_learn.

import type { DomainProfile } from "./domainTypes.ts";

export const EDUCATION_PROFILES = {
  elearning: {
    name: "E-Learning / Course App",
    referenceApps: "10 Minute School, Shikho, Udemy, Coursera",
    palette: "Friendly: bright blue #2563EB or emerald #059669. Warm white #FAFAFA. Yellow #FBBF24 for streaks/highlights. Progress bars in primary. Locked: gray.",
    heroPattern: "Continue Learning card: course thumbnail (colored) + title + % progress bar. Daily goal: X lessons done / Y goal. Streak 🔥 count. Browse Categories horizontal.",
    cardPattern: "Course card: colored placeholder image | title font-semibold | instructor + rating ★4.7 | enrolled count | duration | progress bar if started | price or Free badge. Lesson row: play icon | title | duration font-mono | locked/free.",
    mockData: "Courses: 'JavaScript Basics' (45% done, 4.8★), 'Digital Marketing BD' (Free, 4.5★), 'English Speaking' (72% done). Instructor: Tamim Ahmed, Sarah Islam. Streak: 12 days.",
    icons: "BookOpen, Play, CheckCircle, Lock, Award, Flame, Clock, BarChart",
  },

  language_learning: {
    name: "Language Learning App",
    referenceApps: "Duolingo, Babbel, Memrise, HelloTalk",
    palette: "Duolingo-style: bright green #58CC02 primary on white. Streak: orange #FF9600. Hearts: red. XP: yellow. Correct: green flash. Wrong: red shake.",
    heroPattern: "Daily goal: XP progress bar (X/Y XP). Streak count with flame icon. Current lesson skill tree path. Hearts remaining: ❤️❤️❤️❤️❤️. Continue Lesson big button.",
    cardPattern: "Lesson card: flag emoji + language | skill name | crown icon if mastered | XP reward. Exercise: word/sentence with blank | multiple choice options as large buttons | correct/wrong feedback.",
    mockData: "Language: English for Bangla speakers. Streak: 34 days. XP today: 120/200. Skills: Basics ✓, Phrases ✓, Food (In progress), Travel (Locked). Lesson: 'Greetings' Unit 2.",
    icons: "Flame, Star, Heart, Volume2, Check, X, Trophy, Zap",
  },

  kids_education: {
    name: "Kids Education App",
    referenceApps: "Khan Academy Kids, Endless Alphabet, ABC Mouse",
    palette: "Bright, joyful, accessible: rainbow palette with primary in bright blue #3B82F6 or purple #8B5CF6. Large touch targets. Cartoon-friendly rounded everything. Big bold text.",
    heroPattern: "Character/mascot placeholder (colored circle with face). 'Hello [Name]! Ready to learn?' greeting. Big colorful subject buttons (Math 🔢, Letters 🔤, Colors 🎨, Animals 🐾). Stars collected today.",
    cardPattern: "Activity card: giant colored icon | activity name text-xl font-bold | age badge | stars to earn. Alphabet tile: huge letter centered | image placeholder | word (A for Apple). Number tile: digit + counting dots.",
    mockData: "Name: Rafi (Age 5). Activities: Count to 10, ABCs, Color Match, Animal Sounds. Stars earned: 24 today. Progress: Letters 18/26, Numbers 1-10 ✓.",
    icons: "Star, Heart, Trophy, Play, Volume2, Sun, Moon, Smile",
  },

  coding_learn: {
    name: "Coding / Programming Learning",
    referenceApps: "Mimo, SoloLearn, Codecademy Mobile, Grasshopper",
    palette: "Developer dark: #0D1117 (GitHub-style) or #1A1B26 (editor-style). Syntax colors: string green #98C379, keyword purple #C678DD, function yellow #E5C07B. Terminal feel.",
    heroPattern: "Code editor placeholder (dark bg with syntax-colored lines). Challenge: problem statement + code editor + Run button. XP progress for today. Streak count.",
    cardPattern: "Lesson card: language icon (JS/Python/etc) | lesson title | concept taught | XP reward | Completed/Start. Code challenge: difficulty badge Easy/Medium/Hard | success rate % | time limit.",
    mockData: "Path: JavaScript → React → Node.js. Lessons: Variables (Done), Functions (Done), Arrays (In Progress, 60%), Objects (Locked). Today: 3 lessons, +150 XP. Streak: 7 days.",
    icons: "Code, Terminal, Zap, Trophy, CheckCircle, Lock, Play, BarChart",
  },
} satisfies Record<string, DomainProfile>;
