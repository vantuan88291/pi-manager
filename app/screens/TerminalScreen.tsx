import { FC, useRef, useState } from "react"
import { Pressable, ScrollView, TextStyle, View, ViewStyle } from "react-native"
import { useTranslation } from "react-i18next"

import { AlertModal, type AlertButton } from "@/components/AlertModal"
import { Button } from "@/components/Button"
import { Header } from "@/components/Header"
import { Screen } from "@/components/Screen"
import { TerminalView } from "@/components/Terminal/TerminalView"
import { Text } from "@/components/Text"
import { useTerminal } from "@/hooks/useTerminal"
import type { AppStackScreenProps } from "@/navigators/navigationTypes"
import { useAppTheme } from "@/theme/context"
import { $styles } from "@/theme/styles"
import type { ThemedStyle } from "@/theme/types"

export const TerminalScreen: FC<AppStackScreenProps<"Terminal">> = function TerminalScreen({
  navigation,
}) {
  const { themed } = useAppTheme()
  const { t } = useTranslation()
  const copyScrollRef = useRef<ScrollView>(null)
  const [isExitModalVisible, setIsExitModalVisible] = useState(false)
  const {
    viewRef,
    status,
    error,
    isCtrlActive,
    start,
    handleReady,
    handleResize,
    handleInput,
    sendKey,
    sendArrow,
    toggleCtrl,
    endSession,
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

  const hasEnded = status === "exited" || status === "error"

  const exitModalButtons: AlertButton[] = [
    {
      text: t("common:cancel"),
      style: "cancel",
      onPress: () => setIsExitModalVisible(false),
    },
    {
      text: t("terminal:exit"),
      style: "destructive",
      onPress: () => {
        setIsExitModalVisible(false)
        endSession()
        navigation.goBack()
      },
    },
  ]

  return (
    <Screen preset="fixed" contentContainerStyle={$styles.flex1}>
      <Header titleTx="terminal:title" leftIcon="back" onLeftPress={() => navigation.goBack()} />

      {hasEnded && (
        <View style={themed($statusBar)}>
          <View style={$styles.flex1}>
            <Text
              size="xs"
              tx={status === "exited" ? "terminal:sessionEnded" : "terminal:startFailed"}
            />
            {!!error && <Text size="xs" color="error" text={error} />}
          </View>
          <Button tx="terminal:restart" onPress={start} />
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

      <View style={$styles.row}>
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
            onPress={() =>
              status === "exited" ? navigation.goBack() : setIsExitModalVisible(true)
            }
            style={themed([$key, $exitKey])}
          >
            <Text size="xs" color="error" tx="terminal:exit" />
          </Pressable>
        </View>
      </View>

      <AlertModal
        visible={isExitModalVisible}
        title={t("terminal:exitTitle")}
        message={t("terminal:exitMessage")}
        buttons={exitModalButtons}
        onClose={() => setIsExitModalVisible(false)}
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
