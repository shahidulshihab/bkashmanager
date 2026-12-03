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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      clients: {
        Row: {
          created_at: string
          id: string
          name: string
          notes: string | null
          phone: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          user_id?: string
        }
        Relationships: []
      }
      transaction_allocations: {
        Row: {
          amount: number
          client_id: string | null
          created_at: string
          id: string
          is_personal: boolean
          transaction_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          client_id?: string | null
          created_at?: string
          id?: string
          is_personal?: boolean
          transaction_id: string
          user_id: string
        }
        Update: {
          amount?: number
          client_id?: string | null
          created_at?: string
          id?: string
          is_personal?: boolean
          transaction_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transaction_allocations_user_id_client_id_fkey"
            columns: ["user_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "transaction_allocations_user_id_transaction_id_fkey"
            columns: ["user_id", "transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      transactions: {
        Row: {
          actual_owner_phone: string | null
          amount: number
          bkash_balance: number | null
          client_id: string | null
          created_at: string
          fee: number
          id: string
          is_personal: boolean
          note: string | null
          raw_input_text: string | null
          raw_phone_number: string | null
          receipt_image_path: string | null
          reference: string | null
          status: Database["public"]["Enums"]["bkash_transaction_status"]
          transaction_time: string
          trx_id: string
          type: Database["public"]["Enums"]["bkash_transaction_type"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actual_owner_phone?: string | null
          amount: number
          bkash_balance?: number | null
          client_id?: string | null
          created_at?: string
          fee?: number
          id?: string
          is_personal?: boolean
          note?: string | null
          raw_input_text?: string | null
          raw_phone_number?: string | null
          receipt_image_path?: string | null
          reference?: string | null
          status?: Database["public"]["Enums"]["bkash_transaction_status"]
          transaction_time: string
          trx_id: string
          type: Database["public"]["Enums"]["bkash_transaction_type"]
          updated_at?: string
          user_id: string
        }
        Update: {
          actual_owner_phone?: string | null
          amount?: number
          bkash_balance?: number | null
          client_id?: string | null
          created_at?: string
          fee?: number
          id?: string
          is_personal?: boolean
          note?: string | null
          raw_input_text?: string | null
          raw_phone_number?: string | null
          receipt_image_path?: string | null
          reference?: string | null
          status?: Database["public"]["Enums"]["bkash_transaction_status"]
          transaction_time?: string
          trx_id?: string
          type?: Database["public"]["Enums"]["bkash_transaction_type"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_user_id_client_id_fkey"
            columns: ["user_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assign_bkash_transaction_allocations: {
        Args: {
          p_actual_owner_phone: string
          p_allocations: Json
          p_note: string
          p_transaction_id: string
        }
        Returns: undefined
      }
      create_bkash_transaction_with_allocations: {
        Args: {
          p_actual_owner_phone: string
          p_allocations: Json
          p_amount: number
          p_bkash_balance: number
          p_fee: number
          p_note: string
          p_raw_input_text: string
          p_raw_phone_number: string
          p_receipt_image_path: string
          p_reference: string
          p_status: Database["public"]["Enums"]["bkash_transaction_status"]
          p_transaction_time: string
          p_trx_id: string
          p_type: Database["public"]["Enums"]["bkash_transaction_type"]
        }
        Returns: string
      }
    }
    Enums: {
      bkash_transaction_status: "settled" | "pending_return" | "disputed"
      bkash_transaction_type:
        | "received"
        | "send_money"
        | "cash_out"
        | "payment"
        | "mobile_recharge"
        | "bill_payment"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      bkash_transaction_status: ["settled", "pending_return", "disputed"],
      bkash_transaction_type: [
        "received",
        "send_money",
        "cash_out",
        "payment",
        "mobile_recharge",
        "bill_payment",
      ],
    },
  },
} as const
