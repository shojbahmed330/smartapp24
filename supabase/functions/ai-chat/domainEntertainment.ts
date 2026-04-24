// Entertainment cluster: music_streaming, video_streaming, podcast, ebook_reader, sports_live.

import type { DomainProfile } from "./domainTypes.ts";

export const ENTERTAINMENT_PROFILES = {
  music_streaming: {
    name: "Music Streaming App",
    referenceApps: "Spotify, YouTube Music, Gaana, Hungama",
    palette: "Spotify-dark: #121212 background, #1DB954 green accent. OR vibrant: dark purple #1A0533 + neon accent. Album art dominant colors drive the player UI. White/gray text.",
    heroPattern: "Now Playing: album art (colored gradient placeholder) full-width, song name + artist below, progress bar, controls (shuffle, prev, play/pause, next, repeat). Mini-player sticky bottom.",
    cardPattern: "Song row: album art placeholder | song name font-medium + artist text-sm text-gray-400 | duration font-mono text-xs | heart + 3-dot. Playlist card: colored art | name | track count + total duration.",
    mockData: "Songs: 'Tumi Amar Mon' - Tahsan, 'Ekla Ghor' - Arnob, 'Bhalobashi' - Warfaze. Playlists: Morning Vibes (24 songs), Bangla Classics (45 songs). Now: Track 3 of 12.",
    icons: "Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Heart, Volume2",
  },

  video_streaming: {
    name: "Video Streaming App",
    referenceApps: "Chorki, Bioscope, Hoichoi, Netflix, YouTube",
    palette: "Dark cinematic: #0A0A0A background, #E50914 red (Netflix-style) or #00A8E0 blue. Thumbnails as colored gradient placeholders. White text on dark.",
    heroPattern: "Featured content hero: large colored placeholder with play button overlay + title + genre + rating. Category rows: Trending Now, Continue Watching, New Releases (horizontal scroll).",
    cardPattern: "Content card: 16:9 colored placeholder + play icon on hover | title font-medium | genre + year + rating badge. Continue Watching: thumbnail + progress bar at bottom showing X% watched.",
    mockData: "Shows: 'Mohanagar' (Thriller, 2022, ★4.8), 'Bohubrihi' (Comedy, ★4.5). Movies: '7th Day', 'Aynabazi'. Continue: Mohanagar Ep.4 (65% watched).",
    icons: "Play, Pause, Volume2, Maximize, Heart, Plus, Share2, Search",
  },

  podcast: {
    name: "Podcast App",
    referenceApps: "Spotify Podcasts, Google Podcasts, Pocket Casts, Castbox",
    palette: "Clean audio feel: dark #1C1C1E (iOS-style) or white. Purple #7C3AED or teal accent. Episode art as colored placeholder. Progress bar thin in accent color.",
    heroPattern: "Discover: featured podcast large card. Category pills: Technology, Business, Comedy, True Crime, Education. Your Subscriptions horizontal scroll. New Episodes feed.",
    cardPattern: "Episode row: square colored art placeholder | episode title line-clamp-2 | podcast name text-xs + date | duration font-mono | play button | download icon. Player: artwork + waveform progress bar + speed control.",
    mockData: "Podcasts: 'Tech BD Talk' (45 episodes), 'Startup Stories' (32 episodes). Episode: 'Building in Bangladesh' 1h 12m. Playing: Episode 23, 34:20 of 1:12:00.",
    icons: "Mic, Play, Pause, SkipBack, SkipForward, Download, Plus, Share2",
  },

  ebook_reader: {
    name: "E-Book Reader App",
    referenceApps: "Kindle, Rokomari, Google Play Books, Kobo",
    palette: "Warm reading feel: warm white #FFF8F0 or sepia #F5E6D3 (day), dark #1A1A1A (night). Primary: amber #D97706 or library green #15803D. Comfortable serif-like text.",
    heroPattern: "Library grid: book covers as colored spine placeholders. Continue Reading: progress bar + page X of Y. Categories: Fiction, Non-fiction, Bangla, Educational.",
    cardPattern: "Book card: colored spine/cover placeholder (portrait) | title line-clamp-2 | author text-sm | progress bar if started | rating stars. Reading view: comfortable text size, chapter progress, bookmark button.",
    mockData: "Books: 'Pother Panchali' by Bibhutibhushan (234/412 pages, 56%), 'Humayun Ahmed Collection' (New), 'Atomic Habits' (78/320 pages, 24%). Library: 12 books.",
    icons: "BookOpen, Bookmark, Search, Sun, Moon, Type, Star, Library",
  },

  sports_live: {
    name: "Sports / Live Score App",
    referenceApps: "ESPN, Cricbuzz, Livescore, FotMob, Rooter",
    palette: "Energetic: green #16A34A (cricket field) or blue #1D4ED8 (football). Dark #0F1923 surface. Live: pulsing red dot. Win: green, Loss: red, Draw: gray.",
    heroPattern: "Live match hero: Team A vs Team B | Live score | overs/innings or match time | 'LIVE' pulsing badge. Match timeline/scorecard. Commentary feed.",
    cardPattern: "Match card: two team logos (colored circles with initials) | score font-mono bold | match status (Live/FT/Tomorrow 3PM) | tournament name. Player stat row: player name | stat number font-mono bold | stat label.",
    mockData: "Match: Bangladesh vs India | BANৎ 185/6 (38.2) vs IND 210/4 (50) | Live. Players: Shakib 65 runs, Mustafizur 2/34. Next: Pakistan vs Sri Lanka, Jan 12 2PM.",
    icons: "Trophy, Activity, TrendingUp, Star, Bell, Share2, Play, Users",
  },
} satisfies Record<string, DomainProfile>;
