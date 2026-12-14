import React, { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect } from "expo-router";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { Colors, Radius, Spacing } from "@/constants/design";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/api";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid corporate email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginScreen() {
  const {
    user,
    pendingOrgSelection,
    signIn,
    selectOrganization,
    clearPendingOrgSelection,
  } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [selectingOrgId, setSelectingOrgId] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  if (user) {
    return <Redirect href="/(tabs)" />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await signIn(values.email, values.password);
    } catch (err) {
      if (err instanceof ApiError || err instanceof Error) {
        setServerError(err.message);
      } else {
        setServerError("Unable to reach server. Check your network connection.");
      }
    }
  };

  const handleSelectOrg = async (orgId: string) => {
    setServerError(null);
    setSelectingOrgId(orgId);
    try {
      await selectOrganization(orgId);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Failed to select organization");
    } finally {
      setSelectingOrgId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandBox}>
            <View style={styles.logoCard}>
              <Image
                source={require("../../../assets/images/logo.png")}
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.brandTitle}>
              <Text style={styles.brandOffice}>Office</Text>
              <Text style={styles.brandSync}>Sync</Text>
            </Text>
            <Text style={styles.brandSubtitle}>
              Attend • Update • Perform
            </Text>
          </View>

          {pendingOrgSelection ? (
            <View style={styles.card}>
              <Text style={styles.heading}>Select Organization</Text>
              <Text style={styles.subheading}>
                Choose which organization workspace to open:
              </Text>

              {serverError && (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={18} color={Colors.danger} />
                  <Text style={styles.errorText}>{serverError}</Text>
                </View>
              )}

              <View style={{ gap: 10 }}>
                {pendingOrgSelection.organizations.map((org) => (
                  <Pressable
                    key={org.id}
                    disabled={selectingOrgId !== null}
                    onPress={() => handleSelectOrg(org.id)}
                    style={({ pressed }) => [
                      styles.orgItem,
                      pressed && { backgroundColor: Colors.primarySoft },
                    ]}
                  >
                    <View style={styles.orgIconBox}>
                      {org.logoUrl ? (
                        <Image
                          source={{ uri: org.logoUrl }}
                          style={styles.orgLogo}
                          resizeMode="contain"
                        />
                      ) : (
                        <Ionicons name="business" size={20} color={Colors.primary} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.orgName}>{org.name}</Text>
                      <Text style={styles.orgMeta}>
                        {org.code} • {org.orgRole}
                        {org.employeeCode ? ` • ${org.employeeCode}` : ""}
                      </Text>
                    </View>
                    <Ionicons
                      name={selectingOrgId === org.id ? "hourglass-outline" : "chevron-forward"}
                      size={18}
                      color={Colors.primary}
                    />
                  </Pressable>
                ))}
              </View>

              <Button
                title="Back to Sign In"
                variant="outline"
                onPress={() => {
                  setServerError(null);
                  clearPendingOrgSelection();
                }}
                style={{ marginTop: 16 }}
              />
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.heading}>Sign In</Text>
              <Text style={styles.subheading}>
                Use your work email and password to access your organization.
              </Text>

              {serverError && (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={18} color={Colors.danger} />
                  <Text style={styles.errorText}>{serverError}</Text>
                </View>
              )}

              <Text style={styles.label}>Work Email</Text>
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextInput
                    style={[styles.input, errors.email && styles.inputError]}
                    placeholder="employee@company.com"
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    onBlur={onBlur}
                    onChangeText={onChange}
                    value={value}
                  />
                )}
              />
              {errors.email && (
                <Text style={styles.fieldError}>{errors.email.message}</Text>
              )}

              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordWrap}>
                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <TextInput
                      style={[
                        styles.input,
                        { paddingRight: 44 },
                        errors.password && styles.inputError,
                      ]}
                      placeholder="Enter password"
                      placeholderTextColor={Colors.textMuted}
                      secureTextEntry={!showPassword}
                      onBlur={onBlur}
                      onChangeText={onChange}
                      value={value}
                    />
                  )}
                />
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={Colors.textSecondary}
                  style={styles.eyeIcon}
                  onPress={() => setShowPassword((s) => !s)}
                />
              </View>
              {errors.password && (
                <Text style={styles.fieldError}>{errors.password.message}</Text>
              )}

              <Button
                title="Sign In"
                onPress={handleSubmit(onSubmit)}
                loading={isSubmitting}
                style={{ marginTop: 18 }}
              />
            </View>
          )}

          <Text style={styles.footerNote}>
            Secure multi-tenant HTTPS session • Protected by company policy
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: Spacing.xl,
  },
  brandBox: {
    alignItems: "center",
    marginBottom: Spacing.xxl,
  },
  logoCard: {
    width: 96,
    height: 96,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
    padding: 6,
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  logoImage: {
    width: "100%",
    height: "100%",
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0A2458",
  },
  brandOffice: {
    color: "#0A2458",
  },
  brandSync: {
    color: Colors.primary,
  },
  brandSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
  },
  heading: {
    fontSize: 20,
    fontWeight: "700",
    color: Colors.text,
  },
  subheading: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 4,
    marginBottom: Spacing.lg,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  errorText: {
    flex: 1,
    color: Colors.danger,
    fontSize: 13,
    fontWeight: "500",
  },
  orgItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  orgIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  orgLogo: {
    width: 30,
    height: 30,
  },
  orgName: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
  },
  orgMeta: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.text,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.text,
    backgroundColor: Colors.surface,
  },
  inputError: {
    borderColor: Colors.danger,
  },
  fieldError: {
    fontSize: 12,
    color: Colors.danger,
    marginTop: 4,
  },
  passwordWrap: {
    position: "relative",
    justifyContent: "center",
  },
  eyeIcon: {
    position: "absolute",
    right: 14,
  },
  footerNote: {
    textAlign: "center",
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: Spacing.xl,
  },
});
