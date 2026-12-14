import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { Colors } from "@/constants/design";
import { LoadingView } from "@/components/ui/StateViews";

export default function TabsLayout() {
  const { isLoading, user, organization } = useAuth();
  const insets = useSafeAreaInsets();

  if (isLoading) {
    return <LoadingView label="Loading workspace..." />;
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  const isAdmin = user.role === "ADMIN" || user.role === "HR_MANAGER";

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: {
          backgroundColor: Colors.surface,
        },
        headerTitleStyle: {
          color: Colors.text,
          fontWeight: "700",
          fontSize: 17,
        },
        headerShadowVisible: true,
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.border,
          height: 58 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: isAdmin ? 9 : 11,
          fontWeight: "600",
        },
        tabBarItemStyle: isAdmin ? { paddingHorizontal: 0 } : undefined,
        tabBarAllowFontScaling: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          headerTitle: () => (
            <View style={styles.brandHeader}>
              <Image
                source={
                  organization?.logoUrl
                    ? { uri: organization.logoUrl }
                    : require("../../../assets/images/logo.png")
                }
                style={styles.brandHeaderLogo}
                resizeMode="contain"
              />
              {organization?.name ? (
                <Text style={styles.brandHeaderTitle} numberOfLines={1}>
                  <Text style={{ color: "#0A2458" }}>{organization.name}</Text>
                </Text>
              ) : (
                <Text style={styles.brandHeaderTitle}>
                  <Text style={{ color: "#0A2458" }}>Office</Text>
                  <Text style={{ color: Colors.primary }}>Sync</Text>
                </Text>
              )}
            </View>
          ),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="roster"
        options={{
          title: "Roster",
          headerTitle: "Office Roster",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: "Attendance",
          headerTitle: "Attendance",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="time-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="log"
        options={{
          title: "Log",
          headerTitle: "Daily Attendance Log",
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="meetings"
        options={{
          title: "Meetings",
          headerTitle: "Meeting Attendance",
          href: isAdmin ? undefined : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="calendar-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="work"
        options={{
          title: isAdmin ? "Work" : "Work Update",
          headerTitle: "Daily Work Updates",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="briefcase-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          headerTitle: "My Profile",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-circle-outline" size={size} color={String(color)} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  brandHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
    maxWidth: "100%",
  },
  brandHeaderLogo: {
    width: 28,
    height: 28,
    borderRadius: 6,
    flexShrink: 0,
  },
  brandHeaderTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.text,
    flexShrink: 1,
  },
});
