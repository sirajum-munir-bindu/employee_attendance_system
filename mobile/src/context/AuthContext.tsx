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

export interface OrganizationSummary {
  id: string;
  code: string;
  name: string;
  slug?: string;
  logoUrl: string | null;
  status: string;
}

export interface MembershipOption {
  organizationId: string;
  code: string;
  name: string;
  logoUrl: string | null;
  status: string;
  orgRole: string;
  role: "ADMIN" | "HR_MANAGER" | "EMPLOYEE";
}

export interface SelectableOrganization {
  id: string;
  code: string;
  name: string;
  slug?: string;
  logoUrl: string | null;
  status: string;
  membershipId: string;
  orgRole: string;
  role: "ADMIN" | "HR_MANAGER" | "EMPLOYEE";
  employeeCode: string | null;
  fullName: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  platformRole?: "SUPER_ADMIN" | "USER";
  role: "ADMIN" | "HR_MANAGER" | "EMPLOYEE";
  orgRole?: string | null;
  organizationId?: string | null;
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

export interface PendingOrgSelection {
  selectionToken: string;
  organizations: SelectableOrganization[];
}

interface AuthContextValue {
  isLoading: boolean;
  user: AuthUser | null;
  organization: OrganizationSummary | null;
  memberships: MembershipOption[];
  policy: PolicySummary | null;
  pendingOrgSelection: PendingOrgSelection | null;
  signIn: (email: string, password: string) => Promise<{ requiresOrgSelection: boolean }>;
  selectOrganization: (organizationId: string) => Promise<void>;
  clearPendingOrgSelection: () => void;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<OrganizationSummary | null>(null);
  const [memberships, setMemberships] = useState<MembershipOption[]>([]);
  const [policy, setPolicy] = useState<PolicySummary | null>(null);
  const [pendingOrgSelection, setPendingOrgSelection] =
    useState<PendingOrgSelection | null>(null);

  const handleForcedLogout = useCallback(async () => {
    await clearTokens();
    setUser(null);
    setOrganization(null);
    setMemberships([]);
    setPolicy(null);
    setPendingOrgSelection(null);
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
        setOrganization(null);
        setMemberships([]);
        setPolicy(null);
        return;
      }
      const res = await apiRequest<{
        user: AuthUser;
        organization: OrganizationSummary | null;
        memberships?: MembershipOption[];
        policy: PolicySummary | null;
      }>("/api/auth/me");
      if (!res.data.organization) {
        await clearTokens();
        setUser(null);
        setOrganization(null);
        setMemberships([]);
        setPolicy(null);
        return;
      }
      setUser(res.data.user);
      setOrganization(res.data.organization);
      setMemberships(res.data.memberships ?? []);
      setPolicy(res.data.policy);
    } catch {
      await clearTokens();
      setUser(null);
      setOrganization(null);
      setMemberships([]);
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
            setOrganization(null);
            setMemberships([]);
            setPolicy(null);
          }
          return;
        }
        const res = await apiRequest<{
          user: AuthUser;
          organization: OrganizationSummary | null;
          memberships?: MembershipOption[];
          policy: PolicySummary | null;
        }>("/api/auth/me");
        if (active) {
          if (!res.data.organization) {
            await clearTokens();
            setUser(null);
            setOrganization(null);
            setMemberships([]);
            setPolicy(null);
          } else {
            setUser(res.data.user);
            setOrganization(res.data.organization);
            setMemberships(res.data.memberships ?? []);
            setPolicy(res.data.policy);
          }
        }
      } catch {
        await clearTokens();
        if (active) {
          setUser(null);
          setOrganization(null);
          setMemberships([]);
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
  const orgId = organization?.id;

  useEffect(() => {
    if (!userId || !orgId) return;
    void registerUserPushToken();
    return subscribeToIncomingNotifications(() => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
      if (userRole === "ADMIN" || userRole === "HR_MANAGER") {
        void queryClient.invalidateQueries({ queryKey: ["admin-day-log"] });
        void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      }
    });
  }, [userId, userRole, orgId, queryClient]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{
        requiresOrgSelection?: boolean;
        selectionToken?: string;
        organizations?: SelectableOrganization[];
        accessToken?: string;
        refreshToken?: string;
        user?: AuthUser;
        organization?: OrganizationSummary | null;
        memberships?: MembershipOption[];
      }>("/api/auth/login", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          deviceInfo: "OfficeSync Mobile App",
        }),
      });

      if (res.data.requiresOrgSelection && res.data.selectionToken && res.data.organizations) {
        setPendingOrgSelection({
          selectionToken: res.data.selectionToken,
          organizations: res.data.organizations,
        });
        return { requiresOrgSelection: true };
      }

      if (!res.data.accessToken || !res.data.refreshToken || !res.data.user || !res.data.organization) {
        throw new Error(
          "No active employee organization workspace found. Super Admins should use the Web Dashboard.",
        );
      }

      await saveTokens(res.data.accessToken, res.data.refreshToken);
      setPendingOrgSelection(null);
      setUser(res.data.user);
      setOrganization(res.data.organization);
      setMemberships(res.data.memberships ?? []);
      void refreshSession();
      return { requiresOrgSelection: false };
    },
    [refreshSession],
  );

  const selectOrganization = useCallback(
    async (organizationId: string) => {
      const usingSelectionToken = Boolean(pendingOrgSelection?.selectionToken);
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
        organization: OrganizationSummary;
        memberships?: MembershipOption[];
      }>("/api/auth/select-organization", {
        method: "POST",
        skipAuth: usingSelectionToken,
        body: JSON.stringify({
          ...(usingSelectionToken ? { selectionToken: pendingOrgSelection!.selectionToken } : {}),
          organizationId,
          deviceInfo: "OfficeSync Mobile App",
        }),
      });

      await saveTokens(res.data.accessToken, res.data.refreshToken);
      queryClient.clear();
      setPendingOrgSelection(null);
      setUser(res.data.user);
      setOrganization(res.data.organization);
      setMemberships(res.data.memberships ?? []);
      await refreshSession();
    },
    [pendingOrgSelection, queryClient, refreshSession],
  );

  const clearPendingOrgSelection = useCallback(() => {
    setPendingOrgSelection(null);
  }, []);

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
      value={{
        isLoading,
        user,
        organization,
        memberships,
        policy,
        pendingOrgSelection,
        signIn,
        selectOrganization,
        clearPendingOrgSelection,
        signOut,
        refreshSession,
      }}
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
