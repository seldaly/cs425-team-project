import {
  LayoutDashboard, UserCheck, Users, Smile, QrCode, UtensilsCrossed, Moon, Palette,
  BookOpen, Tv, ClipboardList, MessageCircle, ListChecks, Sun, Star, Heart, ShieldCheck,
  DoorOpen, ArrowRight, MapPin, Megaphone, Webhook, Bell,
} from 'lucide-react';

// One place that maps the icon names used in lib/navItems.js to drawings.
const ICONS = {
  overview: LayoutDashboard, requests: UserCheck, users: Users, children: Smile, scan: QrCode,
  meals: UtensilsCrossed, naps: Moon, activities: Palette, lessons: BookOpen, board: Tv,
  reports: ClipboardList, chat: MessageCircle, attendance: ListChecks, day: Sun, grades: Star,
  parent: Heart, teacher: QrCode, admin: ShieldCheck, arrival: DoorOpen, arrow: ArrowRight, pin: MapPin,
  announcements: Megaphone, webhooks: Webhook, notifications: Bell,
};

export default function Icon({ name, size = 18 }) {
  const Drawing = ICONS[name] || LayoutDashboard;
  return <Drawing size={size} strokeWidth={2} aria-hidden="true" />;
}
