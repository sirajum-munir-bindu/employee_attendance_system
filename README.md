# WorkPulse — Employee Attendance & Work Management System

A production-ready internal employee attendance, roster, and daily work management platform consisting of:

1. **Backend API & Admin Web Dashboard** (`backend/`): Next.js App Router (TypeScript), REST API, Prisma ORM, PostgreSQL (Neon-compatible), JWT access/refresh authentication, role-based access control, rate limiting, audit logging, and CSV exports.
2. **Mobile Application** (`mobile/`): React Native + Expo SDK 58 + TypeScript + Expo Router, TanStack Query, React Hook Form + Zod, Expo SecureStore, and Expo Notifications.

---

## Project Structure

```text
employee_attendance_system/
├── backend/                  # Next.js App Router API + Admin Web Dashboard + Prisma
│   ├── prisma/
│   │   ├── schema.prisma     # Normalized PostgreSQL schema (16 models)
│   │   ├── migrations/       # Prisma migrations
│   │   └── seed.ts           # Development-only seed script
│   ├── scripts/
│   │   └── integration-test.ts
│   └── src/
│       ├── app/
│       │   ├── api/          # REST API endpoints
│       │   ├── admin/        # Responsive Admin Web Console
│       │   └── login/        # Admin/HR login page
│       ├── components/       # AdminShell & UI components
│       └── lib/              # Auth, timezone (Asia/Dhaka), policy, validators, audit
├── mobile/                   # Expo React Native Mobile App (Android/iOS/Web)
│   ├── app.json              # Expo config (Android package, SecureStore, Notifications)
│   ├── eas.json              # EAS Build profiles (preview APK, production AAB)
│   └── src/
│       ├── app/
│       │   ├── (auth)/login.tsx
│       │   └── (tabs)/       # Home, Roster, Attendance, Work Update, Profile
│       ├── components/ui/    # Reusable corporate blue & white UI components
│       ├── constants/        # Design tokens & status badge palette
│       ├── context/          # AuthContext backed by SecureStore
│       └── lib/              # HTTPS API client + token refresh + local reminders
├── docs/
│   └── API.md                # Full REST API reference
└── .env.example              # Environment configuration template
```

---

## 1. Local Development Setup

### Prerequisites
- Node.js 20+ (tested on Node v26.13.1)
- PostgreSQL 15+ (local PostgreSQL or [Neon](https://neon.tech) serverless PostgreSQL)

### Backend & Database Setup

```bash
cd backend
cp .env.example .env
# Edit backend/.env with your PostgreSQL DATABASE_URL and DIRECT_URL, plus strong JWT secrets
npm install
npx prisma migrate dev
npx prisma db seed
npm run dev
```

The backend API and Admin Dashboard will run at `http://localhost:3000`.

### Development Seed Accounts (Development Only)

Created by `npx prisma db seed` (default dev password: `DevPass@2026!`, override via `DEV_SEED_PASSWORD`):

| Role | Email | Usage |
| --- | --- | --- |
| `ADMIN` | `admin@company.local` | Web Admin Console + API |
| `HR_MANAGER` | `hr@company.local` | Web Admin Console + API |
| `EMPLOYEE` | `employee@company.local` | Mobile App (`EMP-1003`) |
| `EMPLOYEE` | `farhana@company.local` | Mobile App (`EMP-1004`) |
| `EMPLOYEE` | `rafiq@company.local` | Mobile App (`EMP-1005`) |
| `EMPLOYEE` | `sadia@company.local` | Mobile App (`EMP-1006`) |

> **Security Note:** Never run development seed credentials in production. `seed.ts` blocks execution when `NODE_ENV=production` unless `ALLOW_DEV_SEED=true` is explicitly provided.

### Mobile App Setup

```bash
cd mobile
cp .env.example .env
# Set EXPO_PUBLIC_API_URL:
#   Android Emulator: http://10.0.2.2:3000
#   Physical Device on LAN: http://<YOUR_LAN_IP>:3000
npm install
npx expo start
```

Press `a` to open on Android Emulator or scan the QR code with a development build / Expo Go.

---

## 2. Testing

Run the end-to-end integration test suite (requires PostgreSQL and built/running backend):

```bash
cd backend
npm run build
npx tsx scripts/integration-test.ts
```

Typecheck and bundle verification:

```bash
cd mobile
npx tsc --noEmit
npx expo export --platform android --output-dir /tmp/expo-check
```

---

## 3. Building the Android APK / AAB (EAS Build)

1. Install and log into EAS CLI:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. Configure production API URL (`EXPO_PUBLIC_API_URL=https://api.yourcompany.com`) in EAS Secrets or `eas.json` environment configuration.
3. Build an installable **Android APK** for internal distribution:
   ```bash
   cd mobile
   eas build --platform android --profile preview
   ```
4. Build a Google Play **Android App Bundle (AAB)** for production:
   ```bash
   cd mobile
   eas build --platform android --profile production
   ```

---

## 4. Production Deployment Guide

### Database (Neon PostgreSQL)
1. Create a Neon PostgreSQL project.
2. Set `DATABASE_URL` to the Neon **pooled** connection string (`?sslmode=require`) and `DIRECT_URL` to the Neon **direct** connection string.
3. Run production migrations:
   ```bash
   cd backend
   npx prisma migrate deploy
   ```
4. Create an initial production administrator securely via a one-time script or protected onboarding flow (never use dev seed passwords).

### Backend & Admin Web Console (Next.js)
1. Deploy `backend/` to Vercel, Railway, Render, Fly.io, or a Docker container behind HTTPS.
2. Configure required production environment variables:
   - `DATABASE_URL` and `DIRECT_URL`
   - `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (48+ random bytes via `openssl rand -base64 48`)
   - `APP_URL` (e.g., `https://workpulse.yourcompany.com`)
   - `CORS_ALLOWED_ORIGINS`
   - `DEFAULT_TIMEZONE=Asia/Dhaka`
3. Build and start:
   ```bash
   npm run build
   npm run start
   ```

---

## 5. API Documentation

See [docs/API.md](docs/API.md) for full endpoint contracts, authentication details, query parameters, and response schemas.
