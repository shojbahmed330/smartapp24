// Transport & Travel cluster: ride_hailing, travel_booking, hotel, flight.

import type { DomainProfile } from "./domainTypes.ts";

export const TRANSPORT_PROFILES = {
  ride_hailing: {
    name: "Ride Hailing App",
    referenceApps: "Pathao, Shohoz, Uber, inDrive, Obhai",
    palette: "Bold: green #16A34A (Pathao) or black #000000 (Uber). Dark map #1A2332. White bottom sheet. Yellow #FCD34D for driver markers. ETA in primary color.",
    heroPattern: "Map area (dark #1A2332 div with subtle grid/dot pattern as placeholder). White bottom sheet: 'Where to?' search input. Recent destinations list. Vehicle type selector: Bike, Car, CNG.",
    cardPattern: "Driver card: avatar | name + rating ★4.8 | vehicle (Honda CB150 | Plate: DHA-1234) | ETA 3 min. Ride history row: origin → destination | date | fare font-mono | Completed badge.",
    mockData: "Drivers: Rahim (★4.8, Honda Bike, 3 min away), Karim (★4.6, Toyota Vios, 7 min). Recent: Dhanmondi→Gulshan ৳140, Mirpur→Motijheel ৳220. Rating prompt after ride.",
    icons: "MapPin, Navigation, Car, Bike, Clock, Star, Phone, Shield",
  },

  travel_booking: {
    name: "Travel / Tour Booking",
    referenceApps: "ShareTrip, GoZayaan, MakeMyTrip, Booking.com",
    palette: "Wanderlust blue #0EA5E9 or golden orange #D97706. Dark navy #0F2044 for hero. White cards. Badge: Sale red, Featured gold.",
    heroPattern: "Destination search: From + To + Date + Travelers. 'Explore Bangladesh' section: Cox's Bazar, Sundarbans, Sylhet (colored placeholder cards). Deal of the day banner.",
    cardPattern: "Tour package card: colored destination image placeholder | destination name font-bold | duration (3D/2N) | highlights (3 bullets) | price from ৳X font-mono | Book Now. Itinerary day row: Day 1: title | bullet points.",
    mockData: "Packages: Cox's Bazar 3D/2N ৳4,500, Sylhet Tea Garden 2D/1N ৳3,200, Sundarbans 4D/3N ৳8,000. Travelers: 2 adults. Departure: Dec 25.",
    icons: "MapPin, Plane, Calendar, Users, Camera, Star, Compass, Umbrella",
  },

  hotel: {
    name: "Hotel Booking App",
    referenceApps: "Booking.com, Agoda, OYO, Hotel BD",
    palette: "Luxury: deep navy #0F1B35 or gold-black. Gold #D4AF37 accent for premium properties. White cards on #F5F5F5. Rating stars in amber.",
    heroPattern: "Search: City + Check-in/out dates + Guests. 'Popular in Dhaka' property list. Filter: Price, Rating, Amenities. Map view toggle.",
    cardPattern: "Hotel card: colored placeholder image | hotel name font-semibold | location | ★4.5 rating + review count | amenity icons (WiFi, Pool, AC, Parking) | price/night font-mono | 'Book Now'.",
    mockData: "Hotels: Le Méridien Dhaka ★4.8 ৳8,500/night, Pan Pacific ★4.7 ৳12,000/night, The Westin ★4.6 ৳9,500/night. Check-in: Jan 5. Guests: 2.",
    icons: "Hotel, MapPin, Star, Wifi, Car, Utensils, Calendar, Users",
  },

  flight: {
    name: "Flight Booking App",
    referenceApps: "ShareTrip, Biman BD, GoZayaan, Skyscanner",
    palette: "Sky blue #0EA5E9 or airline-style deep blue #1E3A5F. White cards. Green #16A34A for cheapest. Orange for limited seats.",
    heroPattern: "Search: From (DAC) + To (CGP) swap button + Date + Class. 'Cheapest Days' calendar mini view. One-way / Round-trip toggle. Recent searches.",
    cardPattern: "Flight card: airline logo placeholder | airline name | DAC→CGP | departure + arrival time | duration (45m) | stops (Non-stop) | seats left warning | price font-mono bold | Select button.",
    mockData: "Flights: Biman BD 06:00→06:45 ৳3,200 (Non-stop), US-Bangla 08:30→09:15 ৳2,800, NovoAir 14:00→14:45 ৳3,500. Date: Jan 10. Passengers: 1.",
    icons: "Plane, MapPin, Calendar, Users, Clock, ArrowLeftRight, Star, AlertCircle",
  },
} satisfies Record<string, DomainProfile>;
