// Shopping cluster profiles: ecommerce, fashion, auction, rental.

import type { DomainProfile } from "./domainTypes.ts";

export const SHOPPING_PROFILES = {
  ecommerce: {
    name: "E-Commerce / Shopping",
    referenceApps: "Daraz, Amazon, Chaldal, Shopify apps",
    palette: "Royal blue #2563EB or vibrant orange #EA580C primary. White background. Light gray #F3F4F6 for sections. Red #EF4444 for sale badges. Green for 'In Stock'.",
    heroPattern: "Banner carousel (colored divs with offer text). Category grid 2x3 (Fashion, Electronics, Home, Beauty, Sports, Books). 'Flash Sale' countdown timer. Featured products horizontal scroll.",
    cardPattern: "Product card: colored placeholder image | product name line-clamp-2 | original price struck-through + sale price font-mono bold + discount % badge. Add to Cart button. Rating stars + review count.",
    mockData: "Products: Smart Watch ৳2,500 (৳4,000), Casual T-Shirt ৳450, Headphones ৳1,800 (৳2,500), Running Shoes ৳2,800. Flash sale: 40% off. 10+ products.",
    icons: "ShoppingCart, Heart, Search, Star, Package, Truck, Tag, Filter, ChevronRight",
  },

  fashion: {
    name: "Fashion / Clothing App",
    referenceApps: "Shajgoj, ASOS, Zara, H&M, Myntra",
    palette: "Elegant and modern: deep black #0A0A0A or rose gold #B76E79 primary. Cream #FAF7F5 background. Accent: blush pink or champagne gold. Minimal, editorial feel.",
    heroPattern: "Full-bleed category hero (colored placeholder). Gender selector: Women / Men / Kids tabs. 'New Arrivals' horizontal scroll with styled cards. Filter chips: Size, Color, Price, Brand.",
    cardPattern: "Product card: tall colored placeholder (portrait ratio) | brand name text-xs text-gray-500 | product name | price font-mono | heart button top-right. Product detail: size selector pills, color dots, Add to Bag CTA.",
    mockData: "Items: Silk Kurti ৳1,200, Denim Jacket ৳2,800, Chiffon Saree ৳3,500, Polo T-Shirt ৳650. Sizes: S, M, L, XL. Colors: Red, Blue, Black, White.",
    icons: "Heart, Search, ShoppingBag, Tag, SlidersHorizontal, Star, Share2, Ruler",
  },

  auction: {
    name: "Auction / Bidding App",
    referenceApps: "eBay, OLX, Bikroy, BdBid",
    palette: "Bold orange #EA580C or deep red #B91C1C for urgency. Dark #111827 surface. Gold #D97706 for winning/highest bids. Countdown timer in red when < 1 hour.",
    heroPattern: "Active auction countdown: large timer (HH:MM:SS in font-mono red). Current bid amount font-mono large + bidder count. 'Place Bid' CTA prominent. Live bid activity feed.",
    cardPattern: "Listing card: colored image placeholder | item name | current bid font-mono | time remaining countdown | bid count | 'Bid Now' button. My Bids row: item | my bid | status (Winning/Outbid/Won).",
    mockData: "Items: iPhone 14 (Current ৳45,000, 23 bids, 2h 15m left), Vintage Watch (৳8,500, 7 bids, 45m left). My bid: Laptop ৳35,000 (Winning).",
    icons: "Gavel, Clock, TrendingUp, Users, Bell, Star, Package, AlertCircle",
  },

  rental: {
    name: "Rental / Property App",
    referenceApps: "Bproperty, Bikroy Property, Airbnb, Roomster",
    palette: "Professional teal #0D9488 or navy #1E3A5F. White cards on #F8FAFC. Badge colors: Available green, Rented red, Featured gold.",
    heroPattern: "Map view (dark colored placeholder with property pin markers). Search with filters: Location, Type, Price Range, Bedrooms. 'Near You' property list below map.",
    cardPattern: "Property card: colored image placeholder | property type (Flat/House/Office) | location | bedrooms/bathrooms icons | rent/month font-mono bold | Available/Rented badge.",
    mockData: "Properties: 3BHK Flat Dhanmondi ৳25,000/mo, 2BHK Gulshan ৳35,000/mo, Office Space Motijheel ৳45,000/mo. Contact: Owner, Agent. 8-10 listings.",
    icons: "Home, MapPin, BedDouble, Bath, Square, Phone, Heart, SlidersHorizontal",
  },
} satisfies Record<string, DomainProfile>;
