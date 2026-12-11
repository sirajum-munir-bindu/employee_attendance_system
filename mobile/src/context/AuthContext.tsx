import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest, setUnauthorizedHandler } from "@/lib/api";
import {
  registerUserPushToken,
  subscribeToIncomingNotifications,
  unregisterPushToken,
} from "@/lib/notifications";
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from "@/lib/storage";

export interface AuthEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  joinDate?: string;
  employmentStatus: string;
  department: { id: string; name: string; code: string };
  designation: { id: string; title: string };
  defaultShift: {
    id: string;
    name: string;
    code: string;
    startTime: string;
    endTime: string;
  } | null;
}

export interface AuthUser {
  id: string;
  email: string;
  role: "ADMIN" | "HR_MANAGER" | "EMPLOYEE";
  employee: AuthEmployee | null;
}

export interface PolicySummary {
  timezone: string;
  officeStartTime: string;
  officeEndTime: string;
  gracePeriodMinutes: number;
  lateThresholdMinutes: number;
  minimumWorkingMinutes: number;
  workReportDeadlineTime: string;
  weekendDays: number[];
}

interface AuthContextValue {
  isLoading: boolean;
  user: AuthUser | null;
  policy: PolicySummary | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [policy, setPolicy] = useState<PolicySummary | null>(null);

  const handleForcedLogout = useCallback(async () => {
    await clearTokens();
    setUser(null);
    setPolicy(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void handleForcedLogout();
    });
    return () => setUnauthorizedHandler(null);
  }, [handleForcedLogout]);

  const refreshSession = useCallback(async () => {
    try {
      const token = await getAccessToken();
      const refresh = await getRefreshToken();
      if (!token && !refresh) {
        setUser(null);
        setPolicy(null);
        return;
      }
      const res = await apiRequest<{ user: AuthUser; policy: PolicySummary }>("/api/auth/me");
      setUser(res.data.user);
      setPolicy(res.data.policy);
    } catch {
      await clearTokens();
      setUser(null);
      setPolicy(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const token = await getAccessToken();
        const refresh = await getRefreshToken();
        if (!token && !refresh) {
          if (active) {
            setUser(null);
            setPolicy(null);
          }
          return;
        }
        const res = await apiRequest<{ user: AuthUser; policy: PolicySummary }>("/api/auth/me");
        if (active) {
          setUser(res.data.user);
          setPolicy(res.data.policy);
        }
      } catch {
        await clearTokens();
        if (active) {
          setUser(null);
          setPolicy(null);
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const userId = user?.id;
  const userRole = user?.role;

  useEffect(() => {
    if (!userId) return;
    void registerUserPushToken();
    return subscribeToIncomingNotifications(() => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (userRole === "ADMIN" || userRole === "HR_MANAGER") {
        void queryClient.invalidateQueries({ queryKey: ["admin-day-log"] });
        void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      }
    });
  }, [userId, userRole, queryClient]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
      }>("/api/auth/login", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          deviceInfo: "OfficeSync Mobile App",
        }),
      });

      await saveTokens(res.data.accessToken, res.data.refreshToken);
      setUser(res.data.user);
      void refreshSession();
    },
    [refreshSession],
  );

  const signOut = useCallback(async () => {
    try {
      await unregisterPushToken();
      const refreshToken = await getRefreshToken();
      await apiRequest("/api/auth/logout", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // Ignore network errors on logout; clear local tokens regardless.
    } finally {
      await handleForcedLogout();
    }
  }, [handleForcedLogout]);

  return (
    <AuthContext.Provider
      value={{ isLoading, user, policy, signIn, signOut, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
