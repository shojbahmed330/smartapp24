// Food & Lifestyle cluster profiles: food_delivery, recipe, grocery, diet_nutrition.

import type { DomainProfile } from "./domainTypes.ts";

export const FOOD_PROFILES = {
  food_delivery: {
    name: "Food Delivery App",
    referenceApps: "Pathao Food, Shohoz Food, Foodpanda, Uber Eats, Zomato",
    palette: "Warm appetizing: orange #FF6B35 or red #E63946 primary. Cream #FFF8F0 background. White cards. Yellow #FCD34D for ratings. Dark #1A1A1A for text.",
    heroPattern: "Search bar top (rounded-2xl). Category pills horizontal scroll (Burger, Pizza, Biryani, Drinks, Snacks). 'Near You' restaurant grid. Promotional banner card with discount text.",
    cardPattern: "Restaurant card: colored food-photo placeholder | name font-semibold | rating ★4.3 + delivery time 25 min + delivery fee. Menu item: name + short description | price font-mono | + button.",
    mockData: "Restaurants: Kacchi Bhai ★4.8, Star Kabab ★4.5, Pizza Hut BD ★4.3, KFC ★4.4. Items: Beef Kacchi ৳320, Chicken Burger ৳180, Mutton Tehari ৳250. Delivery: 20-45 min.",
    icons: "Search, Star, Clock, MapPin, ShoppingCart, Heart, ChefHat, Utensils, Bike",
  },

  recipe: {
    name: "Recipe / Cooking App",
    referenceApps: "Tasty, Yummly, Cookpad, BBC Good Food",
    palette: "Warm and appetizing: deep orange #C2410C or forest green #15803D. Warm white #FFFBF7. Soft yellow #FEF3C7 for highlights. Food photography-style warm tones.",
    heroPattern: "'What to Cook Today?' hero with featured recipe card (large colored food placeholder, recipe name, cook time, difficulty badge). Category pills: Breakfast, Lunch, Dinner, Snack, Dessert.",
    cardPattern: "Recipe card: colored placeholder image (food-relevant gradient) | recipe name font-semibold | cook time + servings + difficulty (Easy/Medium) | heart button. Ingredient row: amount font-mono | ingredient name | checkbox.",
    mockData: "Recipes: Chicken Biryani (45 min, Medium), Beef Curry (60 min, Hard), Panta Bhat (10 min, Easy), Mishti Doi (20 min, Easy). Ingredients with realistic quantities.",
    icons: "ChefHat, Clock, Users, Heart, Bookmark, Star, Flame, Utensils",
  },

  grocery: {
    name: "Grocery / Supermarket App",
    referenceApps: "Chaldal, Shajgoj, BigBasket, Blinkit",
    palette: "Fresh green #16A34A primary. White #FFFFFF background. Light green #F0FDF4 for sections. Orange #EA580C for sale/offers. Clean and fresh feel.",
    heroPattern: "Search bar top. Category grid with colored icons (Vegetables 🥦, Fruits 🍎, Dairy, Meat, Bakery, Beverages). 'Today's Deals' horizontal scroll with discount cards.",
    cardPattern: "Product card: colored placeholder div | product name | weight/quantity (500g, 1kg) | original price struck through + sale price font-mono | 'Add' button with +/- counter. Cart summary sticky bottom.",
    mockData: "Products: Tomato ৳40/kg, Chicken ৳180/kg, Milk (1L) ৳75, Bread ৳45, Egg (12pcs) ৳130. Categories with 8-10 products each. Cart: 5-6 items, total ৳850.",
    icons: "ShoppingCart, Search, Tag, Package, Truck, Clock, Leaf, Apple",
  },

  diet_nutrition: {
    name: "Diet & Nutrition Tracker",
    referenceApps: "MyFitnessPal, Cronometer, Lose It!, Noom",
    palette: "Fresh and healthy: emerald #059669 primary. White cards on #F0FDF4. Calorie ring in gradient (green→yellow→red based on intake). Macro bars: carbs blue, protein red, fat yellow.",
    heroPattern: "Calorie ring: large circle showing X/Y kcal eaten, remaining kcal center. Macro breakdown: 3 mini bars (Carbs Xg, Protein Xg, Fat Xg). Water intake tracker: droplets filled/empty.",
    cardPattern: "Meal section: Breakfast/Lunch/Dinner/Snacks headers with + button. Food log row: food name | serving size | calories font-mono | macros (C/P/F small text) | delete button.",
    mockData: "Goal: 2000 kcal. Eaten: 1,450 kcal. Meals: Breakfast (Oatmeal 350 kcal), Lunch (Rice + Curry 620 kcal), Snack (Banana 89 kcal). Water: 1.2L of 2.5L goal.",
    icons: "Flame, Droplets, Apple, Activity, TrendingUp, Target, Scale, Leaf",
  },
} satisfies Record<string, DomainProfile>;
