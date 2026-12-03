import React from "react";
import { Redirect } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { LoadingView } from "@/components/ui/StateViews";

export default function IndexGate() {
  const { isLoading, user } = useAuth();

  if (isLoading) {
    return <LoadingView label="Restoring secure session..." />;
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  return <Redirect href="/(tabs)" />;
}
