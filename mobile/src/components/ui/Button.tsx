import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  ViewStyle,
} from "react-native";
import { Colors, Radius } from "@/constants/design";

type Variant = "primary" | "secondary" | "success" | "warning" | "danger" | "outline";

export function Button({
  title,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const palette: Record<Variant, { bg: string; text: string; border?: string }> = {
    primary: { bg: Colors.primary, text: "#FFFFFF" },
    secondary: { bg: Colors.primarySoft, text: Colors.primary, border: Colors.primaryBorder },
    success: { bg: Colors.success, text: "#FFFFFF" },
    warning: { bg: Colors.warning, text: "#FFFFFF" },
    danger: { bg: Colors.danger, text: "#FFFFFF" },
    outline: { bg: Colors.surface, text: Colors.text, border: Colors.border },
  };
  const p = palette[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: p.bg,
          borderColor: p.border ?? "transparent",
          borderWidth: p.border ? 1 : 0,
          opacity: disabled || loading ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.text} size="small" />
      ) : (
        <Text style={[styles.label, { color: p.text }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 46,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 15,
    fontWeight: "600",
  },
});
