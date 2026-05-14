import type { TourStep } from "./Tour";

/**
 * Onboarding tour for the AI Workspace (BuilderV2).
 * Targets are matched via `data-tour` attributes on the relevant elements.
 * Mobile uses smaller / shorter labels — handled by the steps below.
 */
export const BUILDER_TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to your AI Workspace",
    body: "এখানে আপনি AI-এর সাথে chat করে full app build করবেন। চলুন quick tour এ ৪টা important জিনিস দেখাই।",
    placement: "center",
  },
  {
    target: '[data-tour="chat-composer"]',
    title: "Chat with the AI",
    body: "এখানে আপনার app টা describe করুন — “EMI calculator with monthly chart” এর মতো specific লিখলে ভালো result পাবেন।",
    placement: "top",
  },
  {
    target: '[data-tour="preview-tab"]',
    title: "Live preview",
    body: "AI যা generate করছে real-time এই tab এ দেখতে পাবেন। প্রতিটা change সাথে সাথে rebuild হয়।",
    placement: "bottom",
  },
  {
    target: '[data-tour="ship-actions"]',
    title: "Brand & build APK",
    body: "App এর নাম, icon set করুন আর APK / AAB download করে Google Play তে publish করুন।",
    placement: "bottom",
  },
  {
    target: '[data-tour="help-link"]',
    title: "Help center",
    body: "আটকে গেলে যেকোনো সময় Help center এ যান বা support কে message করুন। Happy building!",
    placement: "bottom",
  },
];

export const BUILDER_TOUR_KEY = "tour:builder:v1";
