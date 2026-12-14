import React, { useCallback, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, useFocusEffect } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

export interface NoticeRecord {
  id: string;
  title: string;
  content: string;
  priority: "NORMAL" | "IMPORTANT" | "URGENT";
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  authorName: string;
}

function getPriorityTone(priority: string): { bg: string; fg: string; border: string } {
  if (priority === "URGENT") {
    return { bg: Colors.dangerSoft, fg: Colors.danger, border: "#FECACA" };
  }
  if (priority === "IMPORTANT") {
    return { bg: Colors.warningSoft, fg: Colors.warning, border: "#FDE68A" };
  }
  return { bg: Colors.primarySoft, fg: Colors.primary, border: Colors.primaryBorder };
}

function formatNoticeDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function NoticesScreen() {
  const { isLoading, user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [modalVisible, setModalVisible] = useState(false);
  const [editingNotice, setEditingNotice] = useState<NoticeRecord | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "IMPORTANT" | "URGENT">("NORMAL");
  const [isPinned, setIsPinned] = useState(false);

  const noticesQuery = useQuery({
    queryKey: ["notices"],
    enabled: Boolean(user),
    staleTime: 0,
    queryFn: () => apiRequest<NoticeRecord[]>("/api/notices").then((r) => r.data),
  });

  const { refetch } = noticesQuery;

  useFocusEffect(
    useCallback(() => {
      if (user) {
        void refetch();
      }
    }, [user, refetch]),
  );

  const saveMutation = useMutation({
    mutationFn: (payload: {
      id?: string;
      title: string;
      content: string;
      priority: "NORMAL" | "IMPORTANT" | "URGENT";
      isPinned: boolean;
    }) => {
      const body = JSON.stringify({
        title: payload.title,
        content: payload.content,
        priority: payload.priority,
        isPinned: payload.isPinned,
      });
      if (payload.id) {
        return apiRequest<NoticeRecord>(`/api/notices/${payload.id}`, {
          method: "PATCH",
          body,
        });
      }
      return apiRequest<NoticeRecord>("/api/notices", {
        method: "POST",
        body,
      });
    },
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
      setModalVisible(false);
      setEditingNotice(null);
      Alert.alert(
        "Notice Saved",
        variables.id
          ? "The notice has been updated."
          : "Notice published and broadcast to all employees.",
      );
    },
    onError: (err: Error) => {
      Alert.alert("Could Not Save Notice", err.message);
    },
  });

  const togglePinMutation = useMutation({
    mutationFn: (notice: NoticeRecord) =>
      apiRequest<NoticeRecord>(`/api/notices/${notice.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isPinned: !notice.isPinned }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (err: Error) => Alert.alert("Update Failed", err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deleted: boolean }>(`/api/notices/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
    },
    onError: (err: Error) => Alert.alert("Delete Failed", err.message),
  });

  const filteredNotices = useMemo(() => {
    const rows = noticesQuery.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.authorName.toLowerCase().includes(q),
    );
  }, [noticesQuery.data, search]);

  if (isLoading) {
    return <LoadingView label="Loading notices..." />;
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  function openCreateModal() {
    setEditingNotice(null);
    setTitle("");
    setContent("");
    setPriority("NORMAL");
    setIsPinned(false);
    setModalVisible(true);
  }

  function openEditModal(notice: NoticeRecord) {
    setEditingNotice(notice);
    setTitle(notice.title);
    setContent(notice.content);
    setPriority(notice.priority);
    setIsPinned(notice.isPinned);
    setModalVisible(true);
  }

  function handleSave() {
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (trimmedTitle.length < 2) {
      Alert.alert("Title Required", "Enter a notice title (at least 2 characters).");
      return;
    }
    if (trimmedContent.length < 3) {
      Alert.alert("Message Required", "Enter the notice message (at least 3 characters).");
      return;
    }
    saveMutation.mutate({
      id: editingNotice?.id,
      title: trimmedTitle,
      content: trimmedContent,
      priority,
      isPinned,
    });
  }

  function confirmDelete(notice: NoticeRecord) {
    Alert.alert("Delete Notice", `Delete "${notice.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => deleteMutation.mutate(notice.id),
      },
    ]);
  }

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={noticesQuery.isRefetching}
            onRefresh={() => {
              void refetch();
            }}
          />
        }
      >
        <Card style={styles.headerCard}>
          <View style={styles.topRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.pageTitle}>Company Notices</Text>
              <Text style={styles.pageSub}>
                {isAdmin
                  ? "Post announcements and updates for all employees"
                  : "Official company announcements from Administration"}
              </Text>
            </View>
            {isAdmin && (
              <Button
                title="+ Post Notice"
                onPress={openCreateModal}
                style={{ minHeight: 40, paddingHorizontal: 14 }}
              />
            )}
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search notices..."
              placeholderTextColor={Colors.textMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch("")}>
                <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
              </Pressable>
            )}
          </View>
        </Card>

        {noticesQuery.isLoading ? (
          <LoadingView label="Loading notices..." />
        ) : filteredNotices.length === 0 ? (
          <Card>
            <EmptyState
              icon="megaphone-outline"
              title="No Notices Yet"
              subtitle={
                isAdmin
                  ? 'Tap "+ Post Notice" to share an announcement with all employees.'
                  : "No company announcements have been posted yet."
              }
            />
          </Card>
        ) : (
          filteredNotices.map((notice) => {
            const pTone = getPriorityTone(notice.priority);
            return (
              <Card
                key={notice.id}
                style={[styles.noticeCard, notice.isPinned && styles.noticeCardPinned]}
              >
                <View style={styles.noticeTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.badgeRow}>
                      {notice.isPinned && (
                        <View style={styles.pinnedBadge}>
                          <Ionicons name="pin" size={11} color={Colors.primary} />
                          <Text style={styles.pinnedText}>Pinned</Text>
                        </View>
                      )}
                      <View
                        style={[
                          styles.priorityBadge,
                          { backgroundColor: pTone.bg, borderColor: pTone.border },
                        ]}
                      >
                        <Text style={[styles.priorityText, { color: pTone.fg }]}>
                          {notice.priority}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.noticeTitle}>{notice.title}</Text>
                    <Text style={styles.noticeMeta}>
                      By {notice.authorName} • {formatNoticeDate(notice.createdAt)}
                    </Text>
                  </View>

                  {isAdmin && (
                    <View style={styles.actionIcons}>
                      <Pressable
                        onPress={() => togglePinMutation.mutate(notice)}
                        style={styles.iconBtn}
                        hitSlop={6}
                      >
                        <Ionicons
                          name={notice.isPinned ? "pin" : "pin-outline"}
                          size={17}
                          color={Colors.primary}
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => openEditModal(notice)}
                        style={styles.iconBtn}
                        hitSlop={6}
                      >
                        <Ionicons name="create-outline" size={17} color={Colors.primary} />
                      </Pressable>
                      <Pressable
                        onPress={() => confirmDelete(notice)}
                        style={[styles.iconBtn, styles.iconBtnDanger]}
                        hitSlop={6}
                      >
                        <Ionicons name="trash-outline" size={17} color={Colors.danger} />
                      </Pressable>
                    </View>
                  )}
                </View>

                <Text style={styles.noticeContent}>{notice.content}</Text>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Post / Edit Notice Modal (Admin only) */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={[
              styles.modalScroll,
              { paddingBottom: Math.max(insets.bottom + 14, Spacing.lg) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {editingNotice ? "Edit Notice" : "Post Notice for Employees"}
                </Text>
                <Pressable onPress={() => setModalVisible(false)} hitSlop={8}>
                  <Ionicons name="close" size={22} color={Colors.textSecondary} />
                </Pressable>
              </View>

              <Text style={styles.fieldLabel}>Notice Title *</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Office Timing Notice"
                placeholderTextColor={Colors.textMuted}
              />

              <Text style={styles.fieldLabel}>Priority</Text>
              <View style={styles.chipRow}>
                {(["NORMAL", "IMPORTANT", "URGENT"] as const).map((p) => (
                  <Pressable
                    key={p}
                    onPress={() => setPriority(p)}
                    style={[styles.chip, priority === p && styles.chipActive]}
                  >
                    <Text
                      style={[styles.chipText, priority === p && styles.chipTextActive]}
                    >
                      {p}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Message *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                multiline
                value={content}
                onChangeText={setContent}
                placeholder="Write the notice details for all employees..."
                placeholderTextColor={Colors.textMuted}
              />

              <View style={styles.pinRow}>
                <Text style={styles.pinLabel}>Pin notice to top</Text>
                <Switch
                  value={isPinned}
                  onValueChange={setIsPinned}
                  trackColor={{ false: Colors.border, true: Colors.primaryBorder }}
                  thumbColor={isPinned ? Colors.primary : Colors.textMuted}
                />
              </View>

              <View style={styles.modalActions}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setModalVisible(false)}
                  style={{ flex: 1 }}
                />
                <Button
                  title={editingNotice ? "Save" : "Publish Notice"}
                  loading={saveMutation.isPending}
                  onPress={handleSave}
                  style={{ flex: 1.3 }}
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md },
  headerCard: { padding: 14, gap: 10 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pageTitle: { fontSize: 17, fontWeight: "800", color: Colors.text },
  pageSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 10,
    minHeight: 40,
  },
  searchInput: { flex: 1, fontSize: 13, color: Colors.text, paddingVertical: 6 },
  noticeCard: { padding: 14, gap: 10 },
  noticeCardPinned: { borderColor: Colors.primaryBorder, borderWidth: 1.5 },
  noticeTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 6 },
  pinnedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pinnedText: { fontSize: 10, fontWeight: "700", color: Colors.primary },
  priorityBadge: {
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  priorityText: { fontSize: 10, fontWeight: "700" },
  noticeTitle: { fontSize: 15, fontWeight: "800", color: Colors.text },
  noticeMeta: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  actionIcons: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnDanger: { backgroundColor: Colors.dangerSoft },
  noticeContent: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 20,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "center" },
  modalScroll: { flexGrow: 1, justifyContent: "center", padding: Spacing.lg },
  modalCard: { backgroundColor: Colors.surface, borderRadius: Radius.xl, padding: Spacing.lg, gap: 8 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontSize: 17, fontWeight: "800", color: Colors.text },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: Colors.textSecondary, marginTop: 6 },
  input: {
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.text,
  },
  textArea: { height: 110, textAlignVertical: "top" },
  chipRow: { flexDirection: "row", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceMuted,
  },
  chipActive: { backgroundColor: Colors.primarySoft, borderColor: Colors.primary },
  chipText: { fontSize: 11, fontWeight: "700", color: Colors.textSecondary },
  chipTextActive: { color: Colors.primary },
  pinRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  pinLabel: { fontSize: 13, fontWeight: "600", color: Colors.text },
  modalActions: { flexDirection: "row", gap: 10, paddingTop: 6 },
});
