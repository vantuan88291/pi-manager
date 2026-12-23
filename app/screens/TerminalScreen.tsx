import { FC, useRef, useState } from "react"
import { Pressable, ScrollView, TextStyle, View, ViewStyle } from "react-native"
import { useTranslation } from "react-i18next"

import { AlertModal, type AlertButton } from "@/components/AlertModal"
import { Button } from "@/components/Button"
import { Header } from "@/components/Header"
import { Screen } from "@/components/Screen"
import { TerminalView } from "@/components/Terminal/TerminalView"
import { Text } from "@/components/Text"
import { type TerminalStatus, useTerminal } from "@/hooks/useTerminal"
import type { TxKeyPath } from "@/i18n"
import type { AppStackScreenProps } from "@/navigators/navigationTypes"
import { useAppTheme } from "@/theme/context"
import { $styles } from "@/theme/styles"
import type { ThemedStyle } from "@/theme/types"

const STATUS_TX: Partial<Record<TerminalStatus, TxKeyPath>> = {
  exited: "terminal:sessionEnded",
  detached: "terminal:detached",
  error: "terminal:startFailed",
  endFailed: "terminal:endFailed",
}

export const TerminalScreen: FC<AppStackScreenProps<"Terminal">> = function TerminalScreen({
  navigation,
}) {
  const { themed } = useAppTheme()
  const { t } = useTranslation()
  const copyScrollRef = useRef<ScrollView>(null)
  /** The tab that the exit dialog is about, which may stop being the active one meanwhile */
  const [exitTab, setExitTab] = useState<number | null>(null)
  const {
    viewRef,
    status,
    error,
    isCtrlActive,
    tabs,
    activeTab,
    hasTabs,
    canAddTab,
    selectTab,
    addTab,
    restart,
    handleReady,
    handleResize,
    handleInput,
    sendKey,
    sendArrow,
    toggleCtrl,
    endTab,
    copyText,
    openCopyView,
    closeCopyView,
  } = useTerminal()

  // Keys that on-screen keyboards do not have
  const keys = [
    { label: "Ctrl", onPress: toggleCtrl, active: isCtrlActive },
    { label: "Esc", onPress: () => sendKey("\x1b") },
    { label: "Tab", onPress: () => sendKey("\t") },
    { label: "^C", onPress: () => sendKey("\x03") },
    {
      label: t("terminal:copy"),
      onPress: copyText === null ? openCopyView : closeCopyView,
      active: copyText !== null,
    },
    { label: "↑", onPress: () => sendArrow("A") },
    { label: "↓", onPress: () => sendArrow("B") },
    { label: "←", onPress: () => sendArrow("D") },
    { label: "→", onPress: () => sendArrow("C") },
  ]

  const statusTx = STATUS_TX[status]

  const exitModalButtons: AlertButton[] = [
    {
      text: t("common:cancel"),
      style: "cancel",
      onPress: () => setExitTab(null),
    },
    {
      text: t("terminal:exit"),
      style: "destructive",
      onPress: async () => {
        setExitTab(null)
        if (exitTab !== null && (await endTab(exitTab)) && navigation.isFocused()) {
          navigation.goBack()
        }
      },
    },
  ]

  return (
    <Screen preset="fixed" contentContainerStyle={$styles.flex1}>
      <Header titleTx="terminal:title" leftIcon="back" onLeftPress={() => navigation.goBack()} />

      {hasTabs && (
        <View style={themed($tabBar)}>
          {tabs.map((tab) => (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              aria-selected={tab === activeTab}
              onPress={() => selectTab(tab)}
              style={themed([$tab, tab === activeTab && $keyActive])}
            >
              <Text
                size="xs"
                text={String(tab)}
                style={tab === activeTab ? themed($keyActiveText) : undefined}
              />
            </Pressable>
          ))}
          {canAddTab && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("terminal:newTab")}
              onPress={addTab}
              style={themed($tab)}
            >
              <Text size="xs" text="+" />
            </Pressable>
          )}
        </View>
      )}

      {!!statusTx && (
        <View style={themed($statusBar)}>
          <View style={$styles.flex1}>
            <Text size="xs" tx={statusTx} />
            {!!error && <Text size="xs" color="error" text={error} />}
          </View>
          <Button tx="terminal:restart" onPress={restart} />
        </View>
      )}

      <View style={themed($terminal)}>
        <TerminalView
          ref={viewRef}
          onReady={handleReady}
          onInput={handleInput}
          onResize={handleResize}
        />
        {copyText !== null && (
          <View style={themed($copyView)}>
            <View style={themed($copyHeader)}>
              <Text size="xs" style={[$styles.flex1, $copyText]} tx="terminal:copyHint" />
              <Pressable accessibilityRole="button" onPress={closeCopyView} style={themed($key)}>
                <Text size="xs" style={$copyText} tx="common:close" />
              </Pressable>
            </View>
            <ScrollView
              ref={copyScrollRef}
              style={$styles.flex1}
              onContentSizeChange={() => copyScrollRef.current?.scrollToEnd({ animated: false })}
            >
              <Text selectable style={[$copyText, $copyContent]} text={copyText} />
            </ScrollView>
          </View>
        )}
      </View>

      <View style={themed([$styles.row, $actionBar])}>
        <ScrollView
          horizontal
          style={$styles.flex1}
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={themed($keyBar)}
        >
          {keys.map(({ label, onPress, active }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ selected: !!active }}
              onPress={onPress}
              style={themed([$key, !!active && $keyActive])}
            >
              <Text size="xs" text={label} style={active ? themed($keyActiveText) : undefined} />
            </Pressable>
          ))}
        </ScrollView>
        <View style={themed($exitContainer)}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              // Without a tab there is nothing to end
              if (status === "exited" || activeTab === null) navigation.goBack()
              else setExitTab(activeTab)
            }}
            style={themed([$key, $exitKey])}
          >
            <Text size="xs" color="error" tx="terminal:exit" />
          </Pressable>
        </View>
      </View>

      <AlertModal
        visible={exitTab !== null && tabs.includes(exitTab)}
        title={t("terminal:exitTitle")}
        message={t("terminal:exitMessage")}
        buttons={exitModalButtons}
        onClose={() => setExitTab(null)}
      />
    </Screen>
  )
}

const $statusBar: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  flexDirection: "row",
  alignItems: "center",
  gap: spacing.sm,
  paddingHorizontal: spacing.md,
  paddingBottom: spacing.xs,
})

const $tabBar: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  flexDirection: "row",
  gap: spacing.xs,
  paddingHorizontal: spacing.xs,
  paddingBottom: spacing.xs,
})

const $tab: ThemedStyle<ViewStyle> = ({ colors }) => ({
  minWidth: 48,
  minHeight: 36,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 8,
  borderWidth: 1,
  borderColor: colors.border,
})

const $terminal: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  flex: 1,
  minHeight: 0,
  padding: spacing.xs,
  backgroundColor: "#0F172A",
})

const $copyView: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  // Above the helper layers of xterm.js
  zIndex: 20,
  padding: spacing.xs,
  backgroundColor: "#0F172A",
})

const $copyHeader: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  flexDirection: "row",
  alignItems: "center",
  gap: spacing.sm,
  paddingBottom: spacing.xs,
})

const $copyText: TextStyle = {
  color: "#E2E8F0",
}

const $copyContent: TextStyle = {
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  fontSize: 13,
  lineHeight: 18,
}

// Keeps the keys clear of the rounded corners and home indicator of iPhones
const $actionBar: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  paddingBottom: spacing.lg,
})

const $keyBar: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  gap: spacing.xs,
  padding: spacing.xs,
})

const $key: ThemedStyle<ViewStyle> = ({ colors, spacing }) => ({
  minWidth: 44,
  minHeight: 40,
  alignItems: "center",
  justifyContent: "center",
  paddingHorizontal: spacing.sm,
  borderRadius: 8,
  borderWidth: 1,
  borderColor: colors.border,
})

const $exitContainer: ThemedStyle<ViewStyle> = ({ spacing }) => ({
  padding: spacing.xs,
})

const $exitKey: ThemedStyle<ViewStyle> = ({ colors }) => ({
  borderColor: colors.error,
})

const $keyActive: ThemedStyle<ViewStyle> = ({ colors }) => ({
  backgroundColor: colors.tint,
  borderColor: colors.tint,
})

const $keyActiveText: ThemedStyle<TextStyle> = () => ({
  color: "#FFFFFF",
})
