// Project templates — clicking one in Dashboard pre-fills the project + auto-sends a starter prompt in Builder.
// The blueprint detection on the edge function will pick up keywords from the prompt automatically.

export type Template = {
  id: string;
  emoji: string;
  name: string;
  tagline: string;
  gradient: string; // tailwind gradient classes
  defaultName: string;
  defaultDescription: string;
  starterPrompt: string;
};

export const TEMPLATES: Template[] = [
  {
    id: "ecommerce",
    emoji: "🛒",
    name: "E-commerce",
    tagline: "Online store with cart & checkout",
    gradient: "from-pink-500 to-rose-500",
    defaultName: "My Shop",
    defaultDescription: "Mobile e-commerce app with product catalog, cart and checkout.",
    starterPrompt:
      "Build me a complete mobile e-commerce shopping app with home (categories + featured products), product listing, product details (variants + add to cart), cart with quantity controls, checkout (address + payment), orders history, and profile. Use a vibrant gradient brand color and 18+ realistic products.",
  },
  {
    id: "chat",
    emoji: "💬",
    name: "Chat",
    tagline: "WhatsApp-style messaging",
    gradient: "from-emerald-500 to-teal-500",
    defaultName: "My Chat",
    defaultDescription: "Mobile chat / messaging app with conversations and message bubbles.",
    starterPrompt:
      "Build me a complete WhatsApp-style mobile chat / messaging app with chats list, full conversation screen with sent/received bubbles and typing indicator, calls history, contacts, and profile. Include 8+ conversations each with 15+ realistic messages.",
  },
  {
    id: "social",
    emoji: "📱",
    name: "Social Feed",
    tagline: "Instagram-style posts & profiles",
    gradient: "from-fuchsia-500 to-purple-600",
    defaultName: "My Social",
    defaultDescription: "Instagram-like social feed mobile app with posts, likes and comments.",
    starterPrompt:
      "Build me a complete Instagram-style mobile social feed app with feed (stories row + posts), explore grid, create post, notifications, profile with stats, and post details with comments. Use 12+ users and 20+ realistic posts.",
  },
  {
    id: "todo",
    emoji: "📋",
    name: "Todo / Notes",
    tagline: "Task & productivity tracker",
    gradient: "from-indigo-500 to-blue-500",
    defaultName: "My Tasks",
    defaultDescription: "Mobile todo / notes / productivity app with categories.",
    starterPrompt:
      "Build me a complete mobile todo / notes productivity app with today screen, all tasks (filter chips), add task screen, categories with colors, and profile with stats. Include 6 categories and 20+ tasks.",
  },
  {
    id: "fitness",
    emoji: "💪",
    name: "Fitness",
    tagline: "Workout & training tracker",
    gradient: "from-orange-500 to-red-500",
    defaultName: "My Fitness",
    defaultDescription: "Mobile fitness / workout tracker app with exercises and history.",
    starterPrompt:
      "Build me a complete mobile fitness / workout tracker app with home (today's plan + streak), workouts list by muscle group, workout details with exercises and timer, history with calendar heatmap, and profile. Include 8+ workouts.",
  },
  {
    id: "food",
    emoji: "🍔",
    name: "Food Delivery",
    tagline: "Foodpanda-style ordering",
    gradient: "from-amber-500 to-orange-600",
    defaultName: "My Food App",
    defaultDescription: "Foodpanda-style mobile food delivery app with restaurants and menus.",
    starterPrompt:
      "Build me a complete Foodpanda-style mobile food delivery app with home (cuisines + restaurants), restaurant menu, cart with delivery fee, checkout, animated order tracking, orders history, and profile. Include 12+ restaurants each with 8+ menu items.",
  },
  {
    id: "blog",
    emoji: "📚",
    name: "Blog / News",
    tagline: "Medium-style article reader",
    gradient: "from-cyan-500 to-blue-600",
    defaultName: "My Blog",
    defaultDescription: "Medium-style mobile blog / news reader app with articles and categories.",
    starterPrompt:
      "Build me a complete Medium-style mobile blog / news reader app with home (featured + categories + article list), category screen, full article reader with author and reading time, bookmarks, search, and profile. Include 6 categories and 15+ articles with realistic body text.",
  },
  {
    id: "booking",
    emoji: "📅",
    name: "Booking",
    tagline: "Appointment & reservation",
    gradient: "from-violet-500 to-indigo-600",
    defaultName: "My Booking App",
    defaultDescription: "Mobile booking / appointment app with providers and date/time selection.",
    starterPrompt:
      "Build me a complete mobile booking / appointment app with home (services + top rated providers), providers list with filters, provider details with services, booking screen with date strip and time slots, my bookings (upcoming/past), and profile. Include 12+ providers.",
  },
];
