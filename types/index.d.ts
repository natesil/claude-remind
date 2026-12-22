export type Scope = 'project' | 'global'
export type Status = 'pending' | 'fired' | 'done'

export type Reminder = {
  id: string
  /** RFC3339 with offset, e.g. 2026-12-25T09:00:00-05:00 */
  due: string
  created: string
  status: Status
  scope: Scope
  body: string
  /** Absolute path of the .md file */
  path: string
}

declare module 'claude-code' {
  interface PluginState {
    remind: {
      /** Reminders that have come due this session, shown above the prompt */
      due: Reminder[]
    }
  }
}
