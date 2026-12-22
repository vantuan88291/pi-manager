/**
 * The app navigator (formerly "AppNavigator" and "MainNavigator") is used for the primary
 * navigation flows of your app.
 * Generally speaking, it will contain an auth flow (registration, login, forgot password)
 * and a "main" flow which the user will use once logged in.
 */
import { NavigationContainer } from "@react-navigation/native"
import { createNativeStackNavigator } from "@react-navigation/native-stack"

import Config from "@/config"
import { ErrorBoundary } from "@/screens/ErrorScreen/ErrorBoundary"
import { useAppTheme } from "@/theme/context"

import type { AppStackParamList, NavigationProps } from "./navigationTypes"
import { MainTabNavigator } from "./MainTabNavigator"
import { navigationRef, useBackButtonHandler } from "./navigationUtilities"

// Import Phase 2 screens
import { WifiScreen } from "@/screens/WifiScreen"
import { BluetoothScreen } from "@/screens/BluetoothScreen"
import { AudioScreen } from "@/screens/AudioScreen"
import { CameraScreen } from "@/screens/CameraScreen"
import { StorageScreen } from "@/screens/StorageScreen"
import { SettingsScreen } from "@/screens/SettingsScreen"
import { AccessDeniedScreen } from "@/screens/AccessDeniedScreen"
import { TelegramAuthScreen } from "@/screens/TelegramAuthScreen"
import { CronJobScreen } from "@/screens/CronJobScreen"
import { CreateJobScreen } from "@/screens/CreateJobScreen"
import { SystemControlScreen } from "@/screens/SystemControlScreen"
import { FileManagerScreen } from "@/screens/FileManagerScreen"
import { FileEditorScreen } from "@/screens/FileEditorScreen"
import { ModelUsageScreen } from "@/screens/ModelUsageScreen"
import { UsageTrackerScreen } from "@/screens/UsageTrackerScreen"
import { ClaudeModelScreen } from "@/screens/ClaudeModelScreen"
import { TerminalScreen } from "@/screens/TerminalScreen"
import { useSocket } from "@/services/socket/SocketContext"
import { useEffect } from "react"

/**
 * This is a list of all the route names that will exit the app if the back button
 * is pressed while in that screen. Only affects Android.
 */
const exitRoutes = Config.exitRoutes

// Documentation: https://reactnavigation.org/docs/stack-navigator/
const Stack = createNativeStackNavigator<AppStackParamList>()

const AppStack = () => {
  const {
    theme: { colors },
  } = useAppTheme()
  const { state } = useSocket()

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        navigationBarColor: colors.background,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      {/* Show TelegramAuth first, then navigate based on auth state */}
      {state.isAuthenticated ? (
        <>
          <Stack.Screen name="MainTabs" component={MainTabNavigator} />

          {/* Phase 2 Screens */}
          <Stack.Screen name="Wifi" component={WifiScreen} />
          <Stack.Screen name="Bluetooth" component={BluetoothScreen} />
          <Stack.Screen name="Audio" component={AudioScreen} />
          <Stack.Screen name="Camera" component={CameraScreen} />
          <Stack.Screen name="Storage" component={StorageScreen} />
          <Stack.Screen name="Settings" component={SettingsScreen} />
          <Stack.Screen name="AccessDenied" component={AccessDeniedScreen} />
          <Stack.Screen name="CronJob" component={CronJobScreen} />
          <Stack.Screen name="CreateJob" component={CreateJobScreen} />
          <Stack.Screen name="SystemControl" component={SystemControlScreen} />
          <Stack.Screen name="FileManager" component={FileManagerScreen} />
          <Stack.Screen name="FileEditor" component={FileEditorScreen} />
          <Stack.Screen name="ModelUsage" component={ModelUsageScreen} />
          <Stack.Screen name="UsageTracker" component={UsageTrackerScreen} />
          <Stack.Screen name="ClaudeModel" component={ClaudeModelScreen} />
          <Stack.Screen name="Terminal" component={TerminalScreen} />
        </>
      ) : (
        <Stack.Screen name="TelegramAuth" component={TelegramAuthScreen} />
      )}
    </Stack.Navigator>
  )
}

export const AppNavigator = (props: NavigationProps) => {
  const { navigationTheme } = useAppTheme()

  useBackButtonHandler((routeName) => exitRoutes.includes(routeName))

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme} {...props}>
      <ErrorBoundary catchErrors={Config.catchErrors}>
        <AppStack />
      </ErrorBoundary>
    </NavigationContainer>
  )
}
