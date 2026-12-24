// Menu items for each role. `icon` is a name from components/Icon.js, `hint` is the
// one-line description shown on the dashboard overview cards.
export const ROLE_LINKS = {
  admin: [
    { href: '/admin', label: 'Overview', icon: 'overview' },
    { href: '/admin/requests', label: 'Sign-up requests', icon: 'requests', hint: 'Approve or reject new accounts.' },
    { href: '/admin/notifications', label: 'Notifications', icon: 'notifications', hint: 'Every sign-up event, with unread and children counts.' },
    { href: '/admin/users', label: 'Users', icon: 'users', hint: 'Parents, teachers and admins.' },
    { href: '/admin/children', label: 'Children', icon: 'children', hint: 'Every child in the nursery.' },
    { href: '/admin/announcements', label: 'Announcements', icon: 'announcements', hint: 'News for every family.' },
    { href: '/admin/webhooks', label: 'Webhooks', icon: 'webhooks', hint: 'Services told about new messages.' },
  ],
  teacher: [
    { href: '/teacher', label: 'Overview', icon: 'overview' },
    { href: '/teacher/scan', label: 'QR attendance', icon: 'scan', hint: 'Check children in and out.' },
    { href: '/teacher/meals', label: 'Meals', icon: 'meals', hint: 'Log what each child ate.' },
    { href: '/teacher/naps', label: 'Naps', icon: 'naps', hint: 'Record nap start and end.' },
    { href: '/teacher/activities', label: 'Activities', icon: 'activities', hint: 'Post what the class is doing.' },
    { href: '/teacher/lessons', label: 'Lessons', icon: 'lessons', hint: 'Plan and share lessons.' },
    { href: '/teacher/board', label: 'Live board', icon: 'board', hint: 'The live classroom board.' },
    { href: '/teacher/reports', label: 'Daily reports', icon: 'reports', hint: "Write each child's day." },
    { href: '/teacher/chat', label: 'Messages', icon: 'chat', hint: 'Chat with parents.' },
  ],
  parent: [
    { href: '/parent', label: 'Overview', icon: 'overview' },
    { href: '/parent/children', label: 'My children', icon: 'children', hint: 'Your children at the nursery.' },
    { href: '/parent/attendance', label: 'Attendance', icon: 'attendance', hint: 'Check-ins and absences.' },
    { href: '/parent/day', label: "Child's day", icon: 'day', hint: 'Meals, naps and activities.' },
    { href: '/parent/meals', label: 'Meals', icon: 'meals', hint: 'What your child ate.' },
    { href: '/meal-nap-guidelines', label: 'Meal & nap guide', icon: 'naps', hint: 'Food and sleep guidelines.' },
    { href: '/parent/activities', label: 'Activities', icon: 'activities', hint: 'What the class is doing.' },
    { href: '/parent/lessons', label: 'Lesson plan', icon: 'lessons', hint: 'What they are learning.' },
    { href: '/parent/grades', label: 'Grades', icon: 'grades', hint: 'Progress and results.' },
    { href: '/parent/reports', label: 'Daily reports', icon: 'reports', hint: "The teacher's daily report." },
    { href: '/parent/chat', label: 'Messages', icon: 'chat', hint: 'Chat with the teachers.' },
  ],
};

// Public information pages, shown in the footer.
export const PUBLIC_LINKS = [
  { href: '/staff', label: 'Our staff' },
  { href: '/announcements', label: 'Announcements' },
  { href: '/meal-nap-guidelines', label: 'Meal & nap guidelines' },
  { href: '/learning', label: 'How we learn' },
  { href: '/attendance-rules', label: 'Attendance rules' },
  { href: '/help', label: 'Help' },
];
