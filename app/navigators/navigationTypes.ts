import { ComponentProps } from "react"
import { BottomTabScreenProps } from "@react-navigation/bottom-tabs"
import { CompositeScreenProps, NavigationContainer } from "@react-navigation/native"
import { NativeStackScreenProps } from "@react-navigation/native-stack"

import type { CronJobFormData } from "@/utils/cronJobForm"

// Main Tab Navigator types
export type MainTabParamList = {
  Dashboard: undefined
  Control: undefined
  Settings: undefined
}

export type CronJobParamList = {
  CronJob: undefined
}

// App Stack Navigator types
export type AppStackParamList = {
  TelegramAuth: undefined
  MainTabs: undefined
  // Feature screens (Phase 2+)
  Wifi: undefined
  Bluetooth: undefined
  Audio: undefined
  Camera: undefined
  Storage: undefined
  Settings: undefined
  AccessDenied: undefined
  CronJob: undefined
  CreateJob: {
    onSubmit: (data: CronJobFormData, editingJobId?: string) => void
    initialData?: Partial<CronJobFormData>
    editingJobId?: string
  }
  SystemControl: undefined
  FileManager: undefined
  FileEditor: { filePath: string; fileName: string }
  ModelUsage: undefined
  UsageTracker: undefined
  ClaudeModel: undefined
  Terminal: undefined
  // 🔥 Your screens go here
  // IGNITE_GENERATOR_ANCHOR_APP_STACK_PARAM_LIST
}

export type AppStackScreenProps<T extends keyof AppStackParamList> = NativeStackScreenProps<
  AppStackParamList,
  T
>

export type MainTabScreenProps<T extends keyof MainTabParamList> = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, T>,
  AppStackScreenProps<keyof AppStackParamList>
>

export interface NavigationProps extends Partial<
  ComponentProps<typeof NavigationContainer<AppStackParamList>>
> {}
