// Gaming cluster: casual_game, quiz_trivia, word_game, strategy_game.

import type { DomainProfile } from "./domainTypes.ts";

export const GAMING_PROFILES = {
  casual_game: {
    name: "Casual Mobile Game",
    referenceApps: "Candy Crush, Subway Surfers, Temple Run, Among Us Mobile",
    palette: "Vibrant and fun: bright purple #7C3AED + yellow #FBBF24 + pink #EC4899. Dark game surface #0F0F1A. Neon borders. Score in large white font-mono. Buttons with glow effect.",
    heroPattern: "Game logo/title with glowing effect. High Score: font-mono large. Start/Play button animated (pulse or bounce). Leaderboard peek. Lives/coins display top.",
    cardPattern: "Leaderboard row: rank (🥇🥈🥉 or number) | avatar colored | player name | score font-mono bold. Achievement: icon + name + description + locked/unlocked state. Level: number + stars earned.",
    mockData: "Leaderboard: ShadowRider 12,450pts, PixelKing 8,230pts, NightOwl_BD 6,100pts. High score: 9,870pts. Level 23 of 100. Lives: 3. Coins: 1,240.",
    icons: "Trophy, Star, Zap, Shield, Crown, Flame, Award, Heart",
  },

  quiz_trivia: {
    name: "Quiz / Trivia App",
    referenceApps: "Kahoot, QuizUp, Trivia Crack, Duolingo Quiz",
    palette: "Energetic: electric blue #2563EB or vivid purple #7C3AED. Dark #0F172A game surface. Correct: green flash #22C55E. Wrong: red flash #EF4444. Timer bar shrinking in primary.",
    heroPattern: "Question card: question number (3/10) + category badge. Question text large font-semibold. Timer bar at top. 4 answer options as large buttons (A B C D).",
    cardPattern: "Answer button: large rounded-2xl | letter label + answer text | green on correct / red on wrong + correct answer shown. Result: score font-mono + correct count + trophy if passed.",
    mockData: "Categories: Science, History, Geography, Sports, Bangladesh GK. Questions: 10 per round. Sample: 'Capital of Bangladesh?' A) Dhaka B) Chittagong C) Sylhet D) Khulna. Score: 8/10.",
    icons: "Brain, Trophy, Clock, CheckCircle, XCircle, Star, Zap, Target",
  },

  word_game: {
    name: "Word / Puzzle Game",
    referenceApps: "Wordle, Scrabble GO, Word Connect, Alphabear",
    palette: "Classic wordgame: white tiles, green #6AAA64 (correct), yellow #C9B458 (wrong position), gray #787C7E (not in word). Clean minimal dark or light.",
    heroPattern: "5×6 letter grid (Wordle-style) or crossword board. Letter keyboard at bottom. Today's streak + best streak. New Puzzle countdown timer.",
    cardPattern: "Letter tile: square with letter centered font-bold, colored background based on state. Keyboard row: letters as rounded tiles. Stats: Played, Win%, Current Streak, Max Streak.",
    mockData: "Word: 5-letter mystery word. Attempts: 3 of 6 used. Streak: 12 days. Win rate: 87%. Today's hint: 'It flows in rivers'. Stats modal with distribution chart.",
    icons: "Type, Grid, Award, Share2, BarChart2, Clock, RefreshCw, HelpCircle",
  },

  strategy_game: {
    name: "Strategy Game",
    referenceApps: "Clash of Clans, Chess.com, Risk, Civilization mobile",
    palette: "Epic dark: deep black #050505 + gold #D97706 + blood red #B91C1C. Medieval or sci-fi texture feel. Health bars: green→red gradient. Mana: blue.",
    heroPattern: "Base/map overview: dark grid with unit/building icons. Resources bar top (Gold, Wood, Gems with font-mono counts). Action buttons bottom. Turn indicator.",
    cardPattern: "Unit card: unit art placeholder | name font-bold | stats (ATK/DEF/HP) font-mono | level badge. Battle result: winner banner | loot gained + XP. Leaderboard: rank + base name + trophies.",
    mockData: "Resources: Gold 45,230 | Wood 12,000 | Gems 340. Army: 50 Warriors, 20 Archers, 5 Catapults. Trophy count: 2,450. Rank: Gold III.",
    icons: "Shield, Sword, Crown, Trophy, Zap, Target, Users, Map",
  },
} satisfies Record<string, DomainProfile>;
