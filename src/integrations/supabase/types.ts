export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_adjust_credits: {
        Args: { _delta: number; _reason?: string; _user_id: string }
        Returns: undefined
      }
      admin_ban_user: {
        Args: { _reason?: string; _user_id: string }
        Returns: undefined
      }
      admin_bulk_adjust_prices: {
        Args: {
          _flat_delta?: number
          _package_ids: string[]
          _percent?: number
          _round_to?: number
        }
        Returns: number
      }
      admin_bulk_approve_orders: {
        Args: { _order_ids: string[] }
        Returns: number
      }
      admin_bulk_reject_orders: {
        Args: { _order_ids: string[]; _reason?: string }
        Returns: number
      }
      admin_bulk_set_package_active: {
        Args: { _active: boolean; _package_ids: string[] }
        Returns: number
      }
      admin_create_manual_order: {
        Args: {
          _amount?: number
          _credits: number
          _notes?: string
          _package_id: string
          _package_name?: string
          _payment_method?: Database["public"]["Enums"]["payment_method_type"]
          _user_id: string
        }
        Returns: string
      }
      admin_fraud_stats: { Args: never; Returns: Json }
      admin_get_activity_alerts: { Args: never; Returns: Json }
      admin_get_analytics: { Args: never; Returns: Json }
      admin_list_activity: {
        Args: {
          _action?: string
          _actor_id?: string
          _from?: string
          _limit?: number
          _search?: string
          _severity?: Database["public"]["Enums"]["activity_severity"]
          _target_id?: string
          _target_type?: string
          _to?: string
        }
        Returns: {
          action: string
          actor_email: string
          actor_id: string
          actor_role: string
          created_at: string
          id: string
          ip_address: string
          metadata: Json
          new_values: Json
          old_values: Json
          severity: Database["public"]["Enums"]["activity_severity"]
          summary: string
          target_id: string
          target_type: string
          user_agent: string
        }[]
      }
      admin_list_credit_transactions: {
        Args: {
          _from?: string
          _limit?: number
          _source?: Database["public"]["Enums"]["credit_source"]
          _to?: string
          _user_id?: string
        }
        Returns: {
          balance_after: number
          created_at: string
          delta: number
          display_name: string
          email: string
          id: string
          reason: string
          reference_id: string
          source: Database["public"]["Enums"]["credit_source"]
          user_id: string
        }[]
      }
      admin_list_flagged_orders: {
        Args: { _limit?: number; _resolved?: boolean }
        Returns: {
          amount: number
          created_at: string
          display_name: string
          flag_count: number
          flag_types: string[]
          flags: Json
          ip_address: string
          max_severity: Database["public"]["Enums"]["activity_severity"]
          needs_review: boolean
          order_id: string
          package_name: string
          payment_method: Database["public"]["Enums"]["payment_method_type"]
          risk_score: number
          sender_account: string
          status: Database["public"]["Enums"]["order_status"]
          transaction_id: string
          user_email: string
          user_id: string
        }[]
      }
      admin_list_tickets: {
        Args: {
          _limit?: number
          _status?: Database["public"]["Enums"]["support_ticket_status"]
        }
        Returns: {
          admin_unread_count: number
          created_at: string
          display_name: string
          id: string
          last_message_at: string
          last_message_preview: string
          last_sender: Database["public"]["Enums"]["support_sender_type"]
          message_count: number
          priority: Database["public"]["Enums"]["support_ticket_priority"]
          status: Database["public"]["Enums"]["support_ticket_status"]
          subject: string
          user_email: string
          user_id: string
          user_unread_count: number
        }[]
      }
      admin_list_users: {
        Args: never
        Returns: {
          avatar_url: string
          ban_reason: string
          created_at: string
          credit_balance: number
          display_name: string
          email: string
          is_admin: boolean
          is_banned: boolean
          order_count: number
          total_purchased: number
          total_spent: number
          user_id: string
        }[]
      }
      admin_refund_order: {
        Args: { _order_id: string; _reason?: string }
        Returns: undefined
      }
      admin_resolve_flag: {
        Args: { _flag_id: string; _note?: string }
        Returns: undefined
      }
      admin_resolve_order_flags: {
        Args: { _note?: string; _order_id: string }
        Returns: number
      }
      admin_set_ban: {
        Args: { _ban: boolean; _reason?: string; _user_id: string }
        Returns: undefined
      }
      admin_set_role: {
        Args: { _make_admin: boolean; _user_id: string }
        Returns: undefined
      }
      admin_support_stats: { Args: never; Returns: Json }
      admin_unban_user: { Args: { _user_id: string }; Returns: undefined }
      auto_reject_stale_orders: { Args: never; Returns: number }
      auto_reject_stale_orders_cron: { Args: never; Returns: number }
      cleanup_ai_cache: { Args: never; Returns: number }
      consume_credits: {
        Args: { _amount: number; _reason?: string }
        Returns: number
      }
      create_support_ticket: {
        Args: {
          _body: string
          _priority?: Database["public"]["Enums"]["support_ticket_priority"]
          _subject: string
        }
        Returns: string
      }
      get_agent_version_preference: { Args: never; Returns: boolean }
      has_feature_flag: {
        Args: { _flag_key: string; _user_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      log_activity: {
        Args: {
          _action: string
          _metadata?: Json
          _new?: Json
          _old?: Json
          _severity?: Database["public"]["Enums"]["activity_severity"]
          _summary?: string
          _target_id?: string
          _target_type?: string
        }
        Returns: string
      }
      log_auth_event: {
        Args: {
          _action: string
          _email?: string
          _metadata?: Json
          _success?: boolean
        }
        Returns: string
      }
      log_credit_tx: {
        Args: {
          _created_by?: string
          _delta: number
          _reason?: string
          _reference_id?: string
          _source: Database["public"]["Enums"]["credit_source"]
          _user_id: string
        }
        Returns: undefined
      }
      mark_all_notifications_read: { Args: never; Returns: number }
      mark_ticket_read: { Args: { _ticket_id: string }; Returns: undefined }
      post_support_message: {
        Args: { _body: string; _ticket_id: string }
        Returns: string
      }
      record_project_error: {
        Args: {
          _error_message: string
          _error_stack: string
          _file_path: string
          _fix_kind: string
          _fix_summary: string
          _project_id: string
        }
        Returns: string
      }
      redeem_promo_for_order: {
        Args: { _order_id: string }
        Returns: undefined
      }
      send_notification: {
        Args: {
          _body?: string
          _link?: string
          _title: string
          _type?: string
          _user_id: string
        }
        Returns: string
      }
      set_agent_version_preference: {
        Args: { _use_v2: boolean }
        Returns: undefined
      }
      set_ticket_status: {
        Args: {
          _status: Database["public"]["Enums"]["support_ticket_status"]
          _ticket_id: string
        }
        Returns: undefined
      }
      validate_promo: {
        Args: { _amount: number; _code: string; _package_id: string }
        Returns: {
          bonus_credits: number
          discount_amount: number
          final_amount: number
          message: string
          promo_id: string
        }[]
      }
    }
    Enums: {
      activity_severity: "info" | "warn" | "critical"
      app_role: "admin" | "user"
      build_platform: "android" | "ios"
      build_status:
        | "queued"
        | "preparing"
        | "building"
        | "uploading"
        | "ready"
        | "failed"
        | "cancelled"
      credit_source:
        | "purchase"
        | "admin_gift"
        | "admin_deduct"
        | "refund"
        | "ai_usage"
        | "promo_bonus"
        | "signup_bonus"
      fraud_flag_type:
        | "duplicate_txid"
        | "repeat_account"
        | "repeat_ip"
        | "velocity"
        | "banned_user"
        | "mismatched_account"
        | "high_risk_score"
      order_status: "pending" | "approved" | "rejected" | "refunded"
      payment_method_type: "bkash" | "nagad" | "rocket" | "crypto"
      promo_discount_type: "percent" | "flat"
      support_sender_type: "user" | "admin" | "system"
      support_ticket_priority: "low" | "normal" | "high" | "urgent"
      support_ticket_status: "open" | "pending" | "resolved" | "closed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      activity_severity: ["info", "warn", "critical"],
      app_role: ["admin", "user"],
      build_platform: ["android", "ios"],
      build_status: [
        "queued",
        "preparing",
        "building",
        "uploading",
        "ready",
        "failed",
        "cancelled",
      ],
      credit_source: [
        "purchase",
        "admin_gift",
        "admin_deduct",
        "refund",
        "ai_usage",
        "promo_bonus",
        "signup_bonus",
      ],
      fraud_flag_type: [
        "duplicate_txid",
        "repeat_account",
        "repeat_ip",
        "velocity",
        "banned_user",
        "mismatched_account",
        "high_risk_score",
      ],
      order_status: ["pending", "approved", "rejected", "refunded"],
      payment_method_type: ["bkash", "nagad", "rocket", "crypto"],
      promo_discount_type: ["percent", "flat"],
      support_sender_type: ["user", "admin", "system"],
      support_ticket_priority: ["low", "normal", "high", "urgent"],
      support_ticket_status: ["open", "pending", "resolved", "closed"],
    },
  },
} as const
