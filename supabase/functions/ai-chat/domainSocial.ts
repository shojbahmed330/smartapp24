// Social & Communication cluster: social_media, messaging, dating, community_forum.

import type { DomainProfile } from "./domainTypes.ts";

export const SOCIAL_PROFILES = {
  social_media: {
    name: "Social Media App",
    referenceApps: "Instagram, Facebook, Twitter/X, TikTok, BeReal",
    palette: "Clean white #FFFFFF or deep dark #0F0F0F. Gradient accent (purple→pink #A855F7→#EC4899) for interactive elements. Stories ring: gradient border. Like: red #EF4444 when active.",
    heroPattern: "Stories row: circular avatars with gradient ring, 'Your Story' first with + icon. Post feed below. Each post: avatar + username + time | content | image placeholder | action bar.",
    cardPattern: "Post: avatar circle with initials | username font-semibold + time text-xs muted | post text | colored image placeholder | Heart (count) + MessageCircle + Share + Bookmark bar. Comment row: avatar | @username text.",
    mockData: "Users: @rahim_bd (1.2K followers), @sumaiya_islam (4.5K), @arif_photos (8.9K). Posts: 6-8 with varied text. Likes: 234, 1.2K, 45. Comments: 12, 89.",
    icons: "Heart, MessageCircle, Share2, Bookmark, User, Bell, Search, Home, Plus",
  },

  messaging: {
    name: "Messaging / Chat App",
    referenceApps: "WhatsApp, Messenger, Telegram, IMO",
    palette: "Clean white for light or #111B21 (WhatsApp dark) for dark. Primary: teal #25D366 (WhatsApp green) or blue #0084FF (Messenger). Sent bubbles: primary color. Received: gray.",
    heroPattern: "Chat list: avatar + name + last message preview (line-clamp-1) + timestamp + unread count badge. Search bar top. Online indicator green dot on avatar.",
    cardPattern: "Chat list item: avatar colored circle with initials | name font-semibold | last message text-xs text-gray-500 | time text-xs | unread count badge. Chat bubble: sent right (primary bg white text) | received left (gray bg).",
    mockData: "Chats: Rahim Uddin (Hey, are you free? • 2m • 3 unread), Fatema (Thanks! • 1h), Family Group (Karim: Ok done • 3h). Messages with realistic conversation.",
    icons: "MessageCircle, Phone, Video, Search, MoreVertical, Mic, Paperclip, Send, Check",
  },

  dating: {
    name: "Dating App",
    referenceApps: "Tinder, Bumble, Hinge, Aisle",
    palette: "Romantic gradient: hot pink #EC4899 → red #EF4444 for primary. Dark #1A0A1A surface. Gold #D97706 for premium/match. Heart icons in red when liked.",
    heroPattern: "Swipeable profile card stack (large colored placeholder, name+age, location, bio snippet). Like (green heart right) and Pass (red X left) buttons. Match animation when both like.",
    cardPattern: "Profile card: large colored placeholder | Name, Age | distance | bio text-sm. Match row: avatar | name | last message preview | time. Interest tags: pill badges.",
    mockData: "Profiles: Sumaiya, 24, Dhaka (2km away), Student. Arif, 27, Chittagong, Engineer. 5-6 potential matches. Conversations in matches list.",
    icons: "Heart, X, Star, MessageCircle, MapPin, User, Flame, Shield",
  },

  community_forum: {
    name: "Community / Forum App",
    referenceApps: "Reddit, Quora, Discord, Stack Overflow",
    palette: "Reddit-style: orange #FF4500 or Discord: indigo #5865F2. Dark #1A1A1B or light #DAE0E6. Upvote: orange arrow. Awards: gold badges.",
    heroPattern: "Feed with post cards. Category/subreddit selector pills top. Sort: Hot / New / Top tabs. Trending topics sidebar as horizontal scroll.",
    cardPattern: "Post card: community icon + r/community text-xs | title font-semibold | preview text line-clamp-2 | upvote ▲ count | comments count | share. Comment: avatar + username + karma badge | comment text | reply/vote.",
    mockData: "Posts: 'Best biryani in Dhaka?' (234 upvotes, 45 comments), 'JavaScript tips' (1.2K upvotes). Communities: r/Bangladesh, r/DhakaFood, r/BDDev. 8-10 posts.",
    icons: "ArrowUp, MessageSquare, Share2, Bookmark, Award, TrendingUp, Search, Bell",
  },
} satisfies Record<string, DomainProfile>;
