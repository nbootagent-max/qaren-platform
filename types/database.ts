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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      categories: {
        Row: {
          created_at: string
          icon: string | null
          id: string
          is_active: boolean
          name_ar: string
          name_en: string | null
          parent_id: string | null
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string | null
          id?: string
          is_active?: boolean
          name_ar: string
          name_en?: string | null
          parent_id?: string | null
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          icon?: string | null
          id?: string
          is_active?: boolean
          name_ar?: string
          name_en?: string | null
          parent_id?: string | null
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      price_alerts: {
        Row: {
          channel: string
          created_at: string
          id: string
          is_active: boolean
          last_triggered_at: string | null
          percent_drop: number | null
          product_id: string
          target_price: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          percent_drop?: number | null
          product_id: string
          target_price?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          percent_drop?: number | null
          product_id?: string
          target_price?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      price_history: {
        Row: {
          availability: string
          currency: string
          id: number
          observed_at: string
          original_price: number | null
          price: number
          source_reference: string | null
          store_product_id: string
        }
        ComputedFields: never
        Insert: {
          availability?: string
          currency?: string
          id?: never
          observed_at?: string
          original_price?: number | null
          price: number
          source_reference?: string | null
          store_product_id: string
        }
        Update: {
          availability?: string
          currency?: string
          id?: never
          observed_at?: string
          original_price?: number | null
          price?: number
          source_reference?: string | null
          store_product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_history_store_product_id_fkey"
            columns: ["store_product_id"]
            isOneToOne: false
            referencedRelation: "store_products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          attributes: NonNullable<Json>
          color: string | null
          created_at: string
          id: string
          product_id: string
          size_unit: string | null
          size_value: number | null
          sku: string | null
          updated_at: string
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          color?: string | null
          created_at?: string
          id?: string
          product_id: string
          size_unit?: string | null
          size_value?: number | null
          sku?: string | null
          updated_at?: string
          variant_label?: string | null
        }
        Update: {
          attributes?: NonNullable<Json>
          color?: string | null
          created_at?: string
          id?: string
          product_id?: string
          size_unit?: string | null
          size_value?: number | null
          sku?: string | null
          updated_at?: string
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          attributes: NonNullable<Json>
          barcode: string | null
          brand: string | null
          category_id: string | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          model: string | null
          name_ar: string
          name_en: string | null
          normalized_name: string | null
          status: Database["public"]["Enums"]["catalog_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          barcode?: string | null
          brand?: string | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          model?: string | null
          name_ar: string
          name_en?: string | null
          normalized_name?: string | null
          status?: Database["public"]["Enums"]["catalog_status"]
          updated_at?: string
        }
        Update: {
          attributes?: NonNullable<Json>
          barcode?: string | null
          brand?: string | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          model?: string | null
          name_ar?: string
          name_en?: string | null
          normalized_name?: string | null
          status?: Database["public"]["Enums"]["catalog_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          phone: string | null
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      scraping_jobs: {
        Row: {
          connector_id: string | null
          created_at: string
          error_count: number
          error_summary: string | null
          finished_at: string | null
          id: string
          job_type: string
          metadata: NonNullable<Json>
          prices_changed: number
          products_seen: number
          scheduled_at: string
          started_at: string | null
          status: Database["public"]["Enums"]["job_status"]
          store_id: string | null
        }
        ComputedFields: never
        Insert: {
          connector_id?: string | null
          created_at?: string
          error_count?: number
          error_summary?: string | null
          finished_at?: string | null
          id?: string
          job_type?: string
          metadata?: NonNullable<Json>
          prices_changed?: number
          products_seen?: number
          scheduled_at?: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          store_id?: string | null
        }
        Update: {
          connector_id?: string | null
          created_at?: string
          error_count?: number
          error_summary?: string | null
          finished_at?: string | null
          id?: string
          job_type?: string
          metadata?: NonNullable<Json>
          prices_changed?: number
          products_seen?: number
          scheduled_at?: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status"]
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scraping_jobs_connector_id_fkey"
            columns: ["connector_id"]
            isOneToOne: false
            referencedRelation: "store_connectors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scraping_jobs_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_connectors: {
        Row: {
          access_method: string
          config: NonNullable<Json>
          connector_key: string
          created_at: string
          id: string
          last_attempt_at: string | null
          last_error: string | null
          last_success_at: string | null
          max_interval_minutes: number
          min_interval_minutes: number
          status: Database["public"]["Enums"]["connector_status"]
          store_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_method: string
          config?: NonNullable<Json>
          connector_key: string
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          max_interval_minutes?: number
          min_interval_minutes?: number
          status?: Database["public"]["Enums"]["connector_status"]
          store_id: string
          updated_at?: string
        }
        Update: {
          access_method?: string
          config?: NonNullable<Json>
          connector_key?: string
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          max_interval_minutes?: number
          min_interval_minutes?: number
          status?: Database["public"]["Enums"]["connector_status"]
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_connectors_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_products: {
        Row: {
          availability: string
          created_at: string
          currency: string
          external_id: string | null
          id: string
          image_url: string | null
          is_verified_match: boolean
          last_price_at: string | null
          last_seen_at: string | null
          match_confidence: number | null
          match_method: string | null
          product_id: string
          product_url: string
          status: Database["public"]["Enums"]["catalog_status"]
          store_id: string
          title_at_store: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          availability?: string
          created_at?: string
          currency?: string
          external_id?: string | null
          id?: string
          image_url?: string | null
          is_verified_match?: boolean
          last_price_at?: string | null
          last_seen_at?: string | null
          match_confidence?: number | null
          match_method?: string | null
          product_id: string
          product_url: string
          status?: Database["public"]["Enums"]["catalog_status"]
          store_id: string
          title_at_store: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          availability?: string
          created_at?: string
          currency?: string
          external_id?: string | null
          id?: string
          image_url?: string | null
          is_verified_match?: boolean
          last_price_at?: string | null
          last_seen_at?: string | null
          match_confidence?: number | null
          match_method?: string | null
          product_id?: string
          product_url?: string
          status?: Database["public"]["Enums"]["catalog_status"]
          store_id?: string
          title_at_store?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_products_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stores: {
        Row: {
          country_code: string
          created_at: string
          currency: string
          id: string
          last_successful_sync_at: string | null
          logo_url: string | null
          name_ar: string
          name_en: string | null
          slug: string
          status: Database["public"]["Enums"]["catalog_status"]
          terms_url: string | null
          updated_at: string
          website_url: string
        }
        ComputedFields: never
        Insert: {
          country_code?: string
          created_at?: string
          currency?: string
          id?: string
          last_successful_sync_at?: string | null
          logo_url?: string | null
          name_ar: string
          name_en?: string | null
          slug: string
          status?: Database["public"]["Enums"]["catalog_status"]
          terms_url?: string | null
          updated_at?: string
          website_url: string
        }
        Update: {
          country_code?: string
          created_at?: string
          currency?: string
          id?: string
          last_successful_sync_at?: string | null
          logo_url?: string | null
          name_ar?: string
          name_en?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["catalog_status"]
          terms_url?: string | null
          updated_at?: string
          website_url?: string
        }
        Relationships: []
      }
      sync_logs: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          id: number
          job_id: string | null
          level: string
          message: string
          store_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          job_id?: string | null
          level: string
          message: string
          store_id?: string | null
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          job_id?: string | null
          level?: string
          message?: string
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_logs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "scraping_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_logs_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      watchlists: {
        Row: {
          created_at: string
          id: string
          product_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watchlists_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      app_role: "customer" | "admin"
      catalog_status: "draft" | "active" | "archived"
      connector_status: "planned" | "active" | "paused" | "error"
      job_status:
        | "queued"
        | "running"
        | "succeeded"
        | "partial"
        | "failed"
        | "cancelled"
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
      app_role: ["customer", "admin"],
      catalog_status: ["draft", "active", "archived"],
      connector_status: ["planned", "active", "paused", "error"],
      job_status: [
        "queued",
        "running",
        "succeeded",
        "partial",
        "failed",
        "cancelled",
      ],
    },
  },
} as const
