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
      qcp_payment_attention: {
        Row: {
          company_id: string
          created_at: string
          failure_count: number
          first_failed_at: string
          id: string
          invoice_id: string
          last_event_id: string
          last_failed_at: string
          notice_due_at: string
          notice_sent_at: string | null
          resolved_at: string | null
          status: string
          stripe_account_id: string
          stripe_mode: string
          subscription_id: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          failure_count?: number
          first_failed_at: string
          id?: string
          invoice_id: string
          last_event_id: string
          last_failed_at: string
          notice_due_at: string
          notice_sent_at?: string | null
          resolved_at?: string | null
          status?: string
          stripe_account_id: string
          stripe_mode: string
          subscription_id: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          failure_count?: number
          first_failed_at?: string
          id?: string
          invoice_id?: string
          last_event_id?: string
          last_failed_at?: string
          notice_due_at?: string
          notice_sent_at?: string | null
          resolved_at?: string | null
          status?: string
          stripe_account_id?: string
          stripe_mode?: string
          subscription_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qcp_payment_attention_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      qcp_refund_observations: {
        Row: {
          amount_cents: number
          charge_id: string
          company_id: string
          currency: string
          invoice_id: string | null
          last_event_id: string
          observed_at: string
          payment_intent_id: string | null
          provider_created_at: string
          reason: string | null
          refund_id: string
          status: string
          stripe_account_id: string
          stripe_mode: string
        }
        Insert: {
          amount_cents: number
          charge_id: string
          company_id: string
          currency: string
          invoice_id?: string | null
          last_event_id: string
          observed_at?: string
          payment_intent_id?: string | null
          provider_created_at: string
          reason?: string | null
          refund_id: string
          status: string
          stripe_account_id: string
          stripe_mode: string
        }
        Update: {
          amount_cents?: number
          charge_id?: string
          company_id?: string
          currency?: string
          invoice_id?: string | null
          last_event_id?: string
          observed_at?: string
          payment_intent_id?: string | null
          provider_created_at?: string
          reason?: string | null
          refund_id?: string
          status?: string
          stripe_account_id?: string
          stripe_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "qcp_refund_observations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      qcp_voice_budget_policies: {
        Row: {
          daily_company_micro_usd: number
          daily_user_micro_usd: number
          enabled: boolean
          max_reserve_micro_usd: number
          max_upload_bytes: number
          period_company_micro_usd: number
          reviewed_by: string
          stripe_account_id: string
          stripe_mode: string
          updated_at: string
        }
        Insert: {
          daily_company_micro_usd: number
          daily_user_micro_usd: number
          enabled?: boolean
          max_reserve_micro_usd: number
          max_upload_bytes: number
          period_company_micro_usd: number
          reviewed_by: string
          stripe_account_id: string
          stripe_mode: string
          updated_at?: string
        }
        Update: {
          daily_company_micro_usd?: number
          daily_user_micro_usd?: number
          enabled?: boolean
          max_reserve_micro_usd?: number
          max_upload_bytes?: number
          period_company_micro_usd?: number
          reviewed_by?: string
          stripe_account_id?: string
          stripe_mode?: string
          updated_at?: string
        }
        Relationships: []
      }
      qcp_voice_provider_calls: {
        Row: {
          audio_bytes: number
          charged_micro_usd: number
          company_id: string
          completed_at: string | null
          created_at: string
          id: string
          overrun: boolean
          payload_hash: string
          period_start: string
          request_key: string
          reserved_micro_usd: number
          reviewed_at: string | null
          state: string
          stripe_account_id: string
          stripe_mode: string
          subscription_id: string
          user_id: string
        }
        Insert: {
          audio_bytes: number
          charged_micro_usd: number
          company_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          overrun?: boolean
          payload_hash: string
          period_start: string
          request_key: string
          reserved_micro_usd: number
          reviewed_at?: string | null
          state: string
          stripe_account_id: string
          stripe_mode: string
          subscription_id: string
          user_id: string
        }
        Update: {
          audio_bytes?: number
          charged_micro_usd?: number
          company_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          overrun?: boolean
          payload_hash?: string
          period_start?: string
          request_key?: string
          reserved_micro_usd?: number
          reviewed_at?: string | null
          state?: string
          stripe_account_id?: string
          stripe_mode?: string
          subscription_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "qcp_voice_provider_calls_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      demo_budget_counters: {
        Row: {
          scope: string
          scope_key: string
          window_start: string
          expires_at: string
          reserved_credits: number
          settled_credits: number
          updated_at: string
        }
        Insert: {
          scope: string
          scope_key: string
          window_start: string
          expires_at: string
          reserved_credits?: number
          settled_credits?: number
          updated_at?: string
        }
        Update: {
          scope?: string
          scope_key?: string
          window_start?: string
          expires_at?: string
          reserved_credits?: number
          settled_credits?: number
          updated_at?: string
        }
        Relationships: []
      }
      demo_control: {
        Row: {
          id: number
          demo_enabled: boolean
          ai_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          id: number
          demo_enabled?: boolean
          ai_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: number
          demo_enabled?: boolean
          ai_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      demo_sessions: {
        Row: {
          id: string
          anon_user_id: string
          owner_user_id: string | null
          owner_email: string | null
          company_id: string | null
          template_version: string
          ip_hmac: string | null
          status: string
          created_at: string
          activated_at: string | null
          expires_at: string | null
          last_seen_at: string | null
          tutorial_state: unknown
          reset_count: number
          cleanup_started_at: string | null
          cleanup_finished_at: string | null
          failure_context: unknown
        }
        Insert: {
          id?: string
          anon_user_id: string
          owner_user_id: string | null
          owner_email: string | null
          company_id?: string | null
          template_version?: string
          ip_hmac?: string | null
          status?: string
          created_at?: string
          activated_at?: string | null
          expires_at?: string | null
          last_seen_at?: string | null
          tutorial_state?: unknown
          reset_count?: number
          cleanup_started_at?: string | null
          cleanup_finished_at?: string | null
          failure_context?: unknown
        }
        Update: {
          id?: string
          anon_user_id?: string
          owner_user_id?: string | null
          owner_email?: string | null
          company_id?: string | null
          template_version?: string
          ip_hmac?: string | null
          status?: string
          created_at?: string
          activated_at?: string | null
          expires_at?: string | null
          last_seen_at?: string | null
          tutorial_state?: unknown
          reset_count?: number
          cleanup_started_at?: string | null
          cleanup_finished_at?: string | null
          failure_context?: unknown
        }
        Relationships: []
      }
      demo_usage: {
        Row: {
          id: string
          demo_session_id: string
          ip_hmac: string | null
          action_type: string
          action_variant: string | null
          reservation_credits: number
          actual_credits: number | null
          status: string
          provider: string | null
          model: string | null
          request_ref: string | null
          created_at: string
          settled_at: string | null
        }
        Insert: {
          id?: string
          demo_session_id: string
          ip_hmac?: string | null
          action_type: string
          action_variant?: string | null
          reservation_credits?: number
          actual_credits?: number | null
          status?: string
          provider?: string | null
          model?: string | null
          request_ref?: string | null
          created_at?: string
          settled_at?: string | null
        }
        Update: {
          id?: string
          demo_session_id?: string
          ip_hmac?: string | null
          action_type?: string
          action_variant?: string | null
          reservation_credits?: number
          actual_credits?: number | null
          status?: string
          provider?: string | null
          model?: string | null
          request_ref?: string | null
          created_at?: string
          settled_at?: string | null
        }
        Relationships: []
      }

      account_recovery_log: {
        Row: {
          created_at: string
          id: string
          ip: string | null
          new_email: string | null
          old_email: string | null
          outcome: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          ip?: string | null
          new_email?: string | null
          old_email?: string | null
          outcome: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          ip?: string | null
          new_email?: string | null
          old_email?: string | null
          outcome?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_recovery_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      auth_session_debug: {
        Row: {
          cookie_names: string
          created_at: string
          display_mode: string
          id: string
          referer: string
          source: string
          user_agent: string
        }
        Insert: {
          cookie_names?: string
          created_at?: string
          display_mode?: string
          id?: string
          referer?: string
          source?: string
          user_agent?: string
        }
        Update: {
          cookie_names?: string
          created_at?: string
          display_mode?: string
          id?: string
          referer?: string
          source?: string
          user_agent?: string
        }
        Relationships: []
      }

      admin_actions: {
        Row: {
          action_type: string
          admin_email_snapshot: string
          admin_user_id: string | null
          created_at: string
          details: Json | null
          id: string
          reason: string | null
          target_company_id: string | null
          target_company_name_snapshot: string | null
          target_user_email_snapshot: string | null
          target_user_id: string | null
        }
        Insert: {
          action_type: string
          admin_email_snapshot: string
          admin_user_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          reason?: string | null
          target_company_id?: string | null
          target_company_name_snapshot?: string | null
          target_user_email_snapshot?: string | null
          target_user_id?: string | null
        }
        Update: {
          action_type?: string
          admin_email_snapshot?: string
          admin_user_id?: string | null
          created_at?: string
          details?: Json | null
          id?: string
          reason?: string | null
          target_company_id?: string | null
          target_company_name_snapshot?: string | null
          target_user_email_snapshot?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_actions_admin_user_id_fkey"
            columns: ["admin_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_actions_target_company_id_fkey"
            columns: ["target_company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_actions_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_impersonation_sessions: {
        Row: {
          admin_refresh_token: string | null
          admin_user_id: string
          created_at: string
          ended_at: string | null
          exit_token: string
          id: string
          started_at: string
          target_user_id: string
        }
        Insert: {
          admin_refresh_token?: string | null
          admin_user_id: string
          created_at?: string
          ended_at?: string | null
          exit_token?: string
          id?: string
          started_at?: string
          target_user_id: string
        }
        Update: {
          admin_refresh_token?: string | null
          admin_user_id?: string
          created_at?: string
          ended_at?: string | null
          exit_token?: string
          id?: string
          started_at?: string
          target_user_id?: string
        }
        Relationships: []
      }
      ai_scan_jobs: {
        Row: {
          attempt_count: number
          available_at: string
          canvas_height: number | null
          canvas_width: number | null
          company_id: string
          completed_at: string | null
          created_at: string
          current_stage: string | null
          expires_at: string | null
          failure_code: string | null
          failure_message: string | null
          id: string
          idempotency_key: string
          image_data: string | null
          intermediate_result: Json | null
          page_id: string | null
          plan_priority: number
          points_cost: number
          points_state: string
          quality: string
          queue_wait_ms: number | null
          quote_id: string
          result: Json | null
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          attempt_count?: number
          available_at?: string
          canvas_height?: number | null
          canvas_width?: number | null
          company_id: string
          completed_at?: string | null
          created_at?: string
          current_stage?: string | null
          expires_at?: string | null
          failure_code?: string | null
          failure_message?: string | null
          id?: string
          idempotency_key: string
          image_data?: string | null
          intermediate_result?: Json | null
          page_id?: string | null
          plan_priority?: number
          points_cost: number
          points_state?: string
          quality?: string
          queue_wait_ms?: number | null
          quote_id: string
          result?: Json | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempt_count?: number
          available_at?: string
          canvas_height?: number | null
          canvas_width?: number | null
          company_id?: string
          completed_at?: string | null
          created_at?: string
          current_stage?: string | null
          expires_at?: string | null
          failure_code?: string | null
          failure_message?: string | null
          id?: string
          idempotency_key?: string
          image_data?: string | null
          intermediate_result?: Json | null
          page_id?: string | null
          plan_priority?: number
          points_cost?: number
          points_state?: string
          quality?: string
          queue_wait_ms?: number | null
          quote_id?: string
          result?: Json | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_scan_jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_scan_jobs_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "takeoff_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_scan_jobs_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_scan_usage: {
        Row: {
          company_id: string
          completion_tokens: number | null
          created_at: string
          duration_ms: number | null
          error: string | null
          id: string
          model: string | null
          page_id: string | null
          prompt_tokens: number | null
          quote_id: string
          reasoning_tokens: number | null
          success: boolean
          total_tokens: number | null
          user_id: string
        }
        Insert: {
          company_id: string
          completion_tokens?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          model?: string | null
          page_id?: string | null
          prompt_tokens?: number | null
          quote_id: string
          reasoning_tokens?: number | null
          success: boolean
          total_tokens?: number | null
          user_id: string
        }
        Update: {
          company_id?: string
          completion_tokens?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          model?: string | null
          page_id?: string | null
          prompt_tokens?: number | null
          quote_id?: string
          reasoning_tokens?: number | null
          success?: boolean
          total_tokens?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_scan_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_scan_usage_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "takeoff_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_scan_usage_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      alerts: {
        Row: {
          alert_type: string
          bell_cleared_at: string | null
          company_id: string
          created_at: string | null
          id: string
          invoice_id: string | null
          is_read: boolean | null
          message: string | null
          order_id: string | null
          quote_id: string | null
          status: Database["public"]["Enums"]["alert_status"]
          title: string
        }
        Insert: {
          alert_type: string
          bell_cleared_at?: string | null
          company_id: string
          created_at?: string | null
          id?: string
          invoice_id?: string | null
          is_read?: boolean | null
          message?: string | null
          order_id?: string | null
          quote_id?: string | null
          status?: Database["public"]["Enums"]["alert_status"]
          title: string
        }
        Update: {
          alert_type?: string
          bell_cleared_at?: string | null
          company_id?: string
          created_at?: string | null
          id?: string
          invoice_id?: string | null
          is_read?: boolean | null
          message?: string | null
          order_id?: string | null
          quote_id?: string | null
          status?: Database["public"]["Enums"]["alert_status"]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      app_runtime_config: {
        Row: {
          description: string | null
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          description?: string | null
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          description?: string | null
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by_user_id: string | null
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          updated_by_user_id?: string | null
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by_user_id?: string | null
          value?: Json
        }
        Relationships: []
      }
      assistant_configs: {
        Row: {
          company_id: string
          config_updated_at: string
          created_at: string
          custom_rules: string[]
          enabled: boolean
          greeting: string
          id: string
          members_can_manage: boolean
          name: string
          rule_toggles: Json
          updated_at: string
        }
        Insert: {
          company_id: string
          config_updated_at?: string
          created_at?: string
          custom_rules?: string[]
          enabled?: boolean
          greeting?: string
          id?: string
          members_can_manage?: boolean
          name?: string
          rule_toggles?: Json
          updated_at?: string
        }
        Update: {
          company_id?: string
          config_updated_at?: string
          created_at?: string
          custom_rules?: string[]
          enabled?: boolean
          greeting?: string
          id?: string
          members_can_manage?: boolean
          name?: string
          rule_toggles?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_configs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_events: {
        Row: {
          company_id: string | null
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          session_id: string | null
          tool_name: string | null
          user_id: string | null
        }
        Insert: {
          company_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          session_id?: string | null
          tool_name?: string | null
          user_id?: string | null
        }
        Update: {
          company_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          session_id?: string | null
          tool_name?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "assistant_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_feature_flags: {
        Row: {
          company_id: string
          enabled: boolean
          quota_monthly_turns: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          company_id: string
          enabled?: boolean
          quota_monthly_turns?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          company_id?: string
          enabled?: boolean
          quota_monthly_turns?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_feature_flags_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_feature_flags_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_knowledge_chunks: {
        Row: {
          chunk_index: number
          company_id: string
          content: string
          content_hash: string | null
          created_at: string
          doc_id: string
          embedding: string | null
          id: string
          token_count: number | null
        }
        Insert: {
          chunk_index: number
          company_id: string
          content: string
          content_hash?: string | null
          created_at?: string
          doc_id: string
          embedding?: string | null
          id?: string
          token_count?: number | null
        }
        Update: {
          chunk_index?: number
          company_id?: string
          content?: string
          content_hash?: string | null
          created_at?: string
          doc_id?: string
          embedding?: string | null
          id?: string
          token_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_knowledge_chunks_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_knowledge_chunks_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "assistant_knowledge_docs"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_knowledge_docs: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          error: string | null
          file_name: string
          id: string
          published_at: string | null
          size_bytes: number | null
          status: string
          storage_path: string
          withdrawn_at: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          file_name: string
          id?: string
          published_at?: string | null
          size_bytes?: number | null
          status?: string
          storage_path: string
          withdrawn_at?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          file_name?: string
          id?: string
          published_at?: string | null
          size_bytes?: number | null
          status?: string
          storage_path?: string
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_knowledge_docs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_knowledge_docs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          session_id: string
          tool_calls: Json | null
          tool_results: Json | null
        }
        Insert: {
          content?: string
          created_at?: string
          id?: string
          role: string
          session_id: string
          tool_calls?: Json | null
          tool_results?: Json | null
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          session_id?: string
          tool_calls?: Json | null
          tool_results?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "assistant_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "assistant_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_sessions: {
        Row: {
          company_id: string
          created_at: string
          id: string
          last_active_at: string
          retention_until: string | null
          title: string | null
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          last_active_at?: string
          retention_until?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          last_active_at?: string
          retention_until?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_sessions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_token_usage: {
        Row: {
          company_id: string
          id: string
          month_key: string
          total_tokens: number
          updated_at: string
          usage_date: string
          user_id: string
        }
        Insert: {
          company_id: string
          id?: string
          month_key?: string
          total_tokens?: number
          updated_at?: string
          usage_date?: string
          user_id: string
        }
        Update: {
          company_id?: string
          id?: string
          month_key?: string
          total_tokens?: number
          updated_at?: string
          usage_date?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_token_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_turn_reservations: {
        Row: {
          company_id: string
          created_at: string
          run_id: string
          user_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          run_id: string
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          run_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_turn_reservations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_turn_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_usage_events: {
        Row: {
          company_id: string
          created_at: string
          id: string
          model: string | null
          run_id: string | null
          status: string
          tokens_in: number
          tokens_out: number
          user_id: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          model?: string | null
          run_id?: string | null
          status: string
          tokens_in?: number
          tokens_out?: number
          user_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          model?: string | null
          run_id?: string | null
          status?: string
          tokens_in?: number
          tokens_out?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_usage_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_usage_events_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: true
            referencedRelation: "smart_assistant_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_usage_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_workflow_progress: {
        Row: {
          company_id: string
          current_step: string | null
          current_workflow: string | null
          id: string
          updated_at: string
          user_id: string
          workflows_completed: string[]
        }
        Insert: {
          company_id: string
          current_step?: string | null
          current_workflow?: string | null
          id?: string
          updated_at?: string
          user_id: string
          workflows_completed?: string[]
        }
        Update: {
          company_id?: string
          current_step?: string | null
          current_workflow?: string | null
          id?: string
          updated_at?: string
          user_id?: string
          workflows_completed?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "assistant_workflow_progress_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_submissions: {
        Row: {
          answers: Json
          created_at: string | null
          email: string
          id: string
          insights_generated_at: string | null
          paid: boolean | null
          paid_insights: Json | null
          stripe_session_id: string | null
        }
        Insert: {
          answers: Json
          created_at?: string | null
          email: string
          id?: string
          insights_generated_at?: string | null
          paid?: boolean | null
          paid_insights?: Json | null
          stripe_session_id?: string | null
        }
        Update: {
          answers?: Json
          created_at?: string | null
          email?: string
          id?: string
          insights_generated_at?: string | null
          paid?: boolean | null
          paid_insights?: Json | null
          stripe_session_id?: string | null
        }
        Relationships: []
      }
      bulk_operations_log: {
        Row: {
          actual_count: number
          company_id: string
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          operation: string
          outcome: string
          requested_count: number
          skipped_count: number
          target_ids: Json
          user_id: string
        }
        Insert: {
          actual_count?: number
          company_id: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          operation: string
          outcome?: string
          requested_count: number
          skipped_count?: number
          target_ids?: Json
          user_id: string
        }
        Update: {
          actual_count?: number
          company_id?: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          operation?: string
          outcome?: string
          requested_count?: number
          skipped_count?: number
          target_ids?: Json
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_operations_log_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      calibration_feature_flags: {
        Row: {
          company_id: string
          created_at: string
          enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calibration_feature_flags_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calibration_feature_flags_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_maps: {
        Row: {
          catalog_id: string
          column_mapping: Json
          company_id: string
          created_at: string
          id: string
          is_primary: boolean
          name: string
          updated_at: string
        }
        Insert: {
          catalog_id: string
          column_mapping?: Json
          company_id: string
          created_at?: string
          id?: string
          is_primary?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          catalog_id?: string
          column_mapping?: Json
          company_id?: string
          created_at?: string
          id?: string
          is_primary?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_maps_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "catalogs"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_rows: {
        Row: {
          catalog_id: string
          company_id: string
          id: string
          raw_row: Json
          row_index: number
          search_text: string
        }
        Insert: {
          catalog_id: string
          company_id: string
          id?: string
          raw_row: Json
          row_index: number
          search_text: string
        }
        Update: {
          catalog_id?: string
          company_id?: string
          id?: string
          raw_row?: Json
          row_index?: number
          search_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_rows_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "catalogs"
            referencedColumns: ["id"]
          },
        ]
      }
      catalogs: {
        Row: {
          brands: string[] | null
          catalogue_status: string
          column_mapping: Json
          company_id: string
          created_at: string
          data_bytes: number
          default_currency: string | null
          headers: Json
          id: string
          imported_at: string | null
          keywords: string[] | null
          name: string
          original_filename: string | null
          product_categories: string[] | null
          public_description: string | null
          public_title: string | null
          publication_status: string
          published_at: string | null
          published_version: number
          roofing_types: string[] | null
          row_count: number
          search_tsv: unknown
          service_areas: string[] | null
          source_catalog_id: string | null
          source_version: number | null
          status: string
          supplier_profile_id: string | null
          updated_at: string
          uploaded_by: string | null
          valid_from: string | null
          valid_until: string | null
          visibility: string
        }
        Insert: {
          brands?: string[] | null
          catalogue_status?: string
          column_mapping?: Json
          company_id: string
          created_at?: string
          data_bytes?: number
          default_currency?: string | null
          headers?: Json
          id?: string
          imported_at?: string | null
          keywords?: string[] | null
          name: string
          original_filename?: string | null
          product_categories?: string[] | null
          public_description?: string | null
          public_title?: string | null
          publication_status?: string
          published_at?: string | null
          published_version?: number
          roofing_types?: string[] | null
          row_count?: number
          search_tsv?: unknown
          service_areas?: string[] | null
          source_catalog_id?: string | null
          source_version?: number | null
          status?: string
          supplier_profile_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
          valid_from?: string | null
          valid_until?: string | null
          visibility?: string
        }
        Update: {
          brands?: string[] | null
          catalogue_status?: string
          column_mapping?: Json
          company_id?: string
          created_at?: string
          data_bytes?: number
          default_currency?: string | null
          headers?: Json
          id?: string
          imported_at?: string | null
          keywords?: string[] | null
          name?: string
          original_filename?: string | null
          product_categories?: string[] | null
          public_description?: string | null
          public_title?: string | null
          publication_status?: string
          published_at?: string | null
          published_version?: number
          roofing_types?: string[] | null
          row_count?: number
          search_tsv?: unknown
          service_areas?: string[] | null
          source_catalog_id?: string | null
          source_version?: number | null
          status?: string
          supplier_profile_id?: string | null
          updated_at?: string
          uploaded_by?: string | null
          valid_from?: string | null
          valid_until?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalogs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalogs_source_catalog_id_fkey"
            columns: ["source_catalog_id"]
            isOneToOne: false
            referencedRelation: "catalogs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "catalogs_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          billing_model: string;
          admin_override_notes: string | null
          admin_override_plan_code: string | null
          admin_override_until: string | null
          admin_pause_reason: string | null
          admin_paused: boolean
          admin_paused_at: string | null
          admin_paused_by: string | null
          ai_assist_points_reset_at: string | null
          ai_assist_points_used: number
          cancel_at: string | null
          cancel_at_period_end: boolean
          cancellation_confirmation_required_at: string | null
          cancellation_confirmed_at: string | null
          comp_notes: string | null
          comp_until: string | null
          created_at: string
          current_period_end: string | null
          default_currency: string
          default_labor_margin_percent: number | null
          default_language: string
          default_material_margin_percent: number | null
          default_measurement_system: Database["public"]["Enums"]["measurement_system"]
          default_tax_rate: number
          default_trade: Database["public"]["Enums"]["trade"]
          dunning_stage_entered_at: string | null
          first_payment_failure_at: string | null
          id: string
          is_supplier: boolean
          name: string
          notification_prefs: Json
          notify_on_recipient_view: boolean
          onboarding_completed_at: string | null
          payment_details: Json | null
          plan_code: string
          plan_started_at: string
          seat_count: number
          slug: string | null
          storage_limit_bytes: number
          storage_topup_bytes: number
          storage_used_bytes: number
          stripe_customer_id: string | null
          stripe_mode: string | null
          stripe_price_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string
          trial_ends_at: string | null
          trial_started_at: string | null
          updated_at: string
        }
        Insert: {
          billing_model?: string;
          admin_override_notes?: string | null
          admin_override_plan_code?: string | null
          admin_override_until?: string | null
          admin_pause_reason?: string | null
          admin_paused?: boolean
          admin_paused_at?: string | null
          admin_paused_by?: string | null
          ai_assist_points_reset_at?: string | null
          ai_assist_points_used?: number
          cancel_at?: string | null
          cancel_at_period_end?: boolean
          cancellation_confirmation_required_at?: string | null
          cancellation_confirmed_at?: string | null
          comp_notes?: string | null
          comp_until?: string | null
          created_at?: string
          current_period_end?: string | null
          default_currency?: string
          default_labor_margin_percent?: number | null
          default_language?: string
          default_material_margin_percent?: number | null
          default_measurement_system?: Database["public"]["Enums"]["measurement_system"]
          default_tax_rate?: number
          default_trade?: Database["public"]["Enums"]["trade"]
          dunning_stage_entered_at?: string | null
          first_payment_failure_at?: string | null
          id?: string
          is_supplier?: boolean
          name: string
          notification_prefs?: Json
          notify_on_recipient_view?: boolean
          onboarding_completed_at?: string | null
          payment_details?: Json | null
          plan_code: string
          plan_started_at?: string
          seat_count?: number
          slug?: string | null
          storage_limit_bytes?: number
          storage_topup_bytes?: number
          storage_used_bytes?: number
          stripe_customer_id?: string | null
          stripe_mode?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status: string
          trial_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Update: {
          billing_model?: string;
          admin_override_notes?: string | null
          admin_override_plan_code?: string | null
          admin_override_until?: string | null
          admin_pause_reason?: string | null
          admin_paused?: boolean
          admin_paused_at?: string | null
          admin_paused_by?: string | null
          ai_assist_points_reset_at?: string | null
          ai_assist_points_used?: number
          cancel_at?: string | null
          cancel_at_period_end?: boolean
          cancellation_confirmation_required_at?: string | null
          cancellation_confirmed_at?: string | null
          comp_notes?: string | null
          comp_until?: string | null
          created_at?: string
          current_period_end?: string | null
          default_currency?: string
          default_labor_margin_percent?: number | null
          default_language?: string
          default_material_margin_percent?: number | null
          default_measurement_system?: Database["public"]["Enums"]["measurement_system"]
          default_tax_rate?: number
          default_trade?: Database["public"]["Enums"]["trade"]
          dunning_stage_entered_at?: string | null
          first_payment_failure_at?: string | null
          id?: string
          is_supplier?: boolean
          name?: string
          notification_prefs?: Json
          notify_on_recipient_view?: boolean
          onboarding_completed_at?: string | null
          payment_details?: Json | null
          plan_code?: string
          plan_started_at?: string
          seat_count?: number
          slug?: string | null
          storage_limit_bytes?: number
          storage_topup_bytes?: number
          storage_used_bytes?: number
          stripe_customer_id?: string | null
          stripe_mode?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string
          trial_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "companies_admin_override_plan_code_fkey"
            columns: ["admin_override_plan_code"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "companies_admin_paused_by_fkey"
            columns: ["admin_paused_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      company_ai_usage: {
        Row: {
          ai_assist_points_used: number
          company_id: string
          created_at: string
          id: string
          parse_count: number
          period_start: string
          updated_at: string
        }
        Insert: {
          ai_assist_points_used?: number
          company_id: string
          created_at?: string
          id?: string
          parse_count?: number
          period_start: string
          updated_at?: string
        }
        Update: {
          ai_assist_points_used?: number
          company_id?: string
          created_at?: string
          id?: string
          parse_count?: number
          period_start?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_ai_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_attachments: {
        Row: {
          archived_at: string | null
          company_id: string
          created_at: string
          file_name: string
          file_size: number
          id: string
          mime_type: string | null
          name: string
          storage_path: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          company_id: string
          created_at?: string
          file_name: string
          file_size?: number
          id?: string
          mime_type?: string | null
          name: string
          storage_path: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          company_id?: string
          created_at?: string
          file_name?: string
          file_size?: number
          id?: string
          mime_type?: string | null
          name?: string
          storage_path?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_attachments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_quota_offsets: {
        Row: {
          company_id: string
          created_at: string
          id: string
          offset_value: number
          period_start: string
          quota_key: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          offset_value?: number
          period_start?: string
          quota_key: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          offset_value?: number
          period_start?: string
          quota_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_quota_offsets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_quote_usage: {
        Row: {
          company_id: string
          period_start: string
          quotes_created: number
        }
        Insert: {
          company_id: string
          period_start: string
          quotes_created?: number
        }
        Update: {
          company_id?: string
          period_start?: string
          quotes_created?: number
        }
        Relationships: [
          {
            foreignKeyName: "company_quote_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_taxes: {
        Row: {
          archived_at: string | null
          company_id: string
          created_at: string
          id: string
          name: string
          rate_percent: number
          sort_order: number
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          company_id: string
          created_at?: string
          id?: string
          name: string
          rate_percent?: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          company_id?: string
          created_at?: string
          id?: string
          name?: string
          rate_percent?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_taxes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      component_collections: {
        Row: {
          brands: string[] | null
          company_id: string
          created_at: string
          currency: string | null
          id: string
          is_bootstrap: boolean
          is_default_takeoff_library: boolean
          keywords: string[] | null
          name: string
          product_categories: string[] | null
          public_description: string | null
          public_slug: string | null
          public_title: string | null
          publication_status: string
          published_at: string | null
          published_version: number | null
          roofing_types: string[] | null
          search_tsv: unknown
          supplier_profile_id: string | null
          takeoff_enabled: boolean
          unit_system: string
          updated_at: string
          visibility: string
        }
        Insert: {
          brands?: string[] | null
          company_id: string
          created_at?: string
          currency?: string | null
          id?: string
          is_bootstrap?: boolean
          is_default_takeoff_library?: boolean
          keywords?: string[] | null
          name: string
          product_categories?: string[] | null
          public_description?: string | null
          public_slug?: string | null
          public_title?: string | null
          publication_status?: string
          published_at?: string | null
          published_version?: number | null
          roofing_types?: string[] | null
          search_tsv?: unknown
          supplier_profile_id?: string | null
          takeoff_enabled?: boolean
          unit_system?: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          brands?: string[] | null
          company_id?: string
          created_at?: string
          currency?: string | null
          id?: string
          is_bootstrap?: boolean
          is_default_takeoff_library?: boolean
          keywords?: string[] | null
          name?: string
          product_categories?: string[] | null
          public_description?: string | null
          public_slug?: string | null
          public_title?: string | null
          publication_status?: string
          published_at?: string | null
          published_version?: number | null
          roofing_types?: string[] | null
          search_tsv?: unknown
          supplier_profile_id?: string | null
          takeoff_enabled?: boolean
          unit_system?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "component_collections_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "component_collections_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      component_library: {
        Row: {
          assistant_call_name: string | null
          collection_id: string | null
          company_id: string
          component_type: Database["public"]["Enums"]["component_type"]

          cover_width_mm: number | null
          quantity_display: string | null
          created_at: string
          default_labour_rate: number
          default_material_rate: number
          default_pitch_type: Database["public"]["Enums"]["pitch_type"]
          default_waste_fixed: number
          default_waste_percent: number
          default_waste_type: Database["public"]["Enums"]["waste_type"]
          depth_value_mm: number | null
          eligible_for_orders: boolean | null
          flashing_ids: string[] | null
          height_value_mm: number | null
          id: string
          imported_at: string | null
          is_active: boolean
          is_system: boolean
          is_takeoff_default: boolean
          measurement_type: Database["public"]["Enums"]["measurement_type"]
          name: string
          notes: string | null
          pack_coverage_m2: number | null
          pack_price: number | null
          pack_size: number | null
          pricing_strategy: Database["public"]["Enums"]["pricing_strategy"]
          show_dimensions_default: boolean
          show_price_default: boolean
          sku: string | null

          sold_by: string | null
          sort_order: number
          source_component_id: string | null
          source_library_id: string | null
          source_version: number | null
          supplier_profile_id: string | null
          takeoff_slot: string | null
          updated_at: string
          waste_unit: Database["public"]["Enums"]["waste_unit"]
          pricing_setup_draft_id: string | null
          pricing_setup_practice: boolean
          pricing_setup_price_set_id: string | null
          pricing_setup_template_slug: string | null
          pricing_setup_template_version: number | null
          pricing_setup_example_currency: string | null
          pricing_setup_verified_at: string | null
          pricing_setup_verified_by: string | null
        }
        Insert: {
          assistant_call_name?: string | null
          collection_id?: string | null
          company_id: string
          component_type?: Database["public"]["Enums"]["component_type"]

          cover_width_mm?: number | null
          quantity_display?: string | null
          created_at?: string
          default_labour_rate?: number
          default_material_rate?: number
          default_pitch_type?: Database["public"]["Enums"]["pitch_type"]
          default_waste_fixed?: number
          default_waste_percent?: number
          default_waste_type?: Database["public"]["Enums"]["waste_type"]
          depth_value_mm?: number | null
          eligible_for_orders?: boolean | null
          flashing_ids?: string[] | null
          height_value_mm?: number | null
          id?: string
          imported_at?: string | null
          is_active?: boolean
          is_system?: boolean
          is_takeoff_default?: boolean
          measurement_type: Database["public"]["Enums"]["measurement_type"]
          name: string
          notes?: string | null
          pack_coverage_m2?: number | null
          pack_price?: number | null
          pack_size?: number | null
          pricing_strategy?: Database["public"]["Enums"]["pricing_strategy"]
          show_dimensions_default?: boolean
          show_price_default?: boolean
          sku?: string | null

          sold_by?: string | null
          sort_order?: number
          source_component_id?: string | null
          source_library_id?: string | null
          source_version?: number | null
          supplier_profile_id?: string | null
          takeoff_slot?: string | null
          updated_at?: string
          waste_unit?: Database["public"]["Enums"]["waste_unit"]
          pricing_setup_draft_id?: string | null
          pricing_setup_practice?: boolean
          pricing_setup_price_set_id?: string | null
          pricing_setup_template_slug?: string | null
          pricing_setup_template_version?: number | null
          pricing_setup_example_currency?: string | null
          pricing_setup_verified_at?: string | null
          pricing_setup_verified_by?: string | null
        }
        Update: {
          assistant_call_name?: string | null
          collection_id?: string | null
          company_id?: string
          component_type?: Database["public"]["Enums"]["component_type"]

          cover_width_mm?: number | null
          quantity_display?: string | null
          created_at?: string
          default_labour_rate?: number
          default_material_rate?: number
          default_pitch_type?: Database["public"]["Enums"]["pitch_type"]
          default_waste_fixed?: number
          default_waste_percent?: number
          default_waste_type?: Database["public"]["Enums"]["waste_type"]
          depth_value_mm?: number | null
          eligible_for_orders?: boolean | null
          flashing_ids?: string[] | null
          height_value_mm?: number | null
          id?: string
          imported_at?: string | null
          is_active?: boolean
          is_system?: boolean
          is_takeoff_default?: boolean
          measurement_type?: Database["public"]["Enums"]["measurement_type"]
          name?: string
          notes?: string | null
          pack_coverage_m2?: number | null
          pack_price?: number | null
          pack_size?: number | null
          pricing_strategy?: Database["public"]["Enums"]["pricing_strategy"]
          show_dimensions_default?: boolean
          show_price_default?: boolean
          sku?: string | null

          sold_by?: string | null
          sort_order?: number
          source_component_id?: string | null
          source_library_id?: string | null
          source_version?: number | null
          supplier_profile_id?: string | null
          takeoff_slot?: string | null
          updated_at?: string
          waste_unit?: Database["public"]["Enums"]["waste_unit"]
          pricing_setup_draft_id?: string | null
          pricing_setup_practice?: boolean | null
          pricing_setup_price_set_id?: string | null
          pricing_setup_template_slug?: string | null
          pricing_setup_template_version?: number | null
          pricing_setup_example_currency?: string | null
          pricing_setup_verified_at?: string | null
          pricing_setup_verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "component_library_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "component_library_source_component_id_fkey"
            columns: ["source_component_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "component_library_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_component_library_collection_same_company"
            columns: ["company_id", "collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["company_id", "id"]
          },
        ]
      }
      contact_enquiries: {
        Row: {
          company: string | null
          created_at: string | null
          email: string
          id: number
          message: string
          name: string
          source: string | null
          subject: string | null
        }
        Insert: {
          company?: string | null
          created_at?: string | null
          email: string
          id?: number
          message: string
          name: string
          source?: string | null
          subject?: string | null
        }
        Update: {
          company?: string | null
          created_at?: string | null
          email?: string
          id?: number
          message?: string
          name?: string
          source?: string | null
          subject?: string | null
        }
        Relationships: []
      }
      copilot_progress: {
        Row: {
          company_id: string
          copilot_enabled: boolean | null
          copilot_visible: boolean | null
          created_at: string | null
          current_guide: string | null
          current_step: number | null
          dismiss_component_edit_warning: boolean
          dismiss_practice_pricing_banner: boolean | null
          guides_completed: string[] | null
          id: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          company_id: string
          copilot_enabled?: boolean | null
          copilot_visible?: boolean | null
          created_at?: string | null
          current_guide?: string | null
          current_step?: number | null
          dismiss_component_edit_warning?: boolean
          dismiss_practice_pricing_banner?: boolean | null
          guides_completed?: string[] | null
          id?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          company_id?: string
          copilot_enabled?: boolean | null
          copilot_visible?: boolean | null
          created_at?: string | null
          current_guide?: string | null
          current_step?: number | null
          dismiss_component_edit_warning?: boolean
          dismiss_practice_pricing_banner?: boolean | null
          guides_completed?: string[] | null
          id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "copilot_progress_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_execution_log: {
        Row: {
          details: Json | null
          error: string | null
          finished_at: string | null
          id: string
          job_name: string
          started_at: string
          status: string
        }
        Insert: {
          details?: Json | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_name: string
          started_at?: string
          status?: string
        }
        Update: {
          details?: Json | null
          error?: string | null
          finished_at?: string | null
          id?: string
          job_name?: string
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      customer_quote_lines: {
        Row: {
          base_unit_cost: number | null
          created_at: string
          custom_amount: number | null
          custom_text: string | null
          id: string
          include_in_total: boolean | null
          is_visible: boolean
          line_labor_margin_percent: number | null
          line_margin_percent: number | null
          line_set_type: string | null
          line_type: Database["public"]["Enums"]["line_type"]
          quantity: number
          quantity_text: string | null
          quote_component_id: string | null
          quote_id: string
          show_dimensions: boolean
          show_price: boolean
          show_units: boolean | null
          sort_order: number
          unit_price: number | null
          updated_at: string
        }
        Insert: {
          base_unit_cost?: number | null
          created_at?: string
          custom_amount?: number | null
          custom_text?: string | null
          id?: string
          include_in_total?: boolean | null
          is_visible?: boolean
          line_labor_margin_percent?: number | null
          line_margin_percent?: number | null
          line_set_type?: string | null
          line_type?: Database["public"]["Enums"]["line_type"]
          quantity?: number
          quantity_text?: string | null
          quote_component_id?: string | null
          quote_id: string
          show_dimensions?: boolean
          show_price?: boolean
          show_units?: boolean | null
          sort_order?: number
          unit_price?: number | null
          updated_at?: string
        }
        Update: {
          base_unit_cost?: number | null
          created_at?: string
          custom_amount?: number | null
          custom_text?: string | null
          id?: string
          include_in_total?: boolean | null
          is_visible?: boolean
          line_labor_margin_percent?: number | null
          line_margin_percent?: number | null
          line_set_type?: string | null
          line_type?: Database["public"]["Enums"]["line_type"]
          quantity?: number
          quantity_text?: string | null
          quote_component_id?: string | null
          quote_id?: string
          show_dimensions?: boolean
          show_price?: boolean
          show_units?: boolean | null
          sort_order?: number
          unit_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_quote_lines_quote_component_id_fkey"
            columns: ["quote_component_id"]
            isOneToOne: false
            referencedRelation: "quote_components"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_quote_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_quote_templates: {
        Row: {
          company_address: string | null
          company_email: string | null
          company_id: string
          company_logo_url: string | null
          company_name: string | null
          company_phone: string | null
          created_at: string
          footer_text: string | null
          id: string
          is_starter_template: boolean
          name: string
          updated_at: string
        }
        Insert: {
          company_address?: string | null
          company_email?: string | null
          company_id: string
          company_logo_url?: string | null
          company_name?: string | null
          company_phone?: string | null
          created_at?: string
          footer_text?: string | null
          id?: string
          is_starter_template?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          company_address?: string | null
          company_email?: string | null
          company_id?: string
          company_logo_url?: string | null
          company_name?: string | null
          company_phone?: string | null
          created_at?: string
          footer_text?: string | null
          id?: string
          is_starter_template?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_quote_templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_chunks: {
        Row: {
          chunk_index: number
          content: string
          content_hash: string
          embedding: string
          heading: string
          id: string
          section: string
          slug: string
          token_count: number
          updated_at: string
        }
        Insert: {
          chunk_index?: number
          content: string
          content_hash: string
          embedding: string
          heading?: string
          id?: string
          section?: string
          slug: string
          token_count?: number
          updated_at?: string
        }
        Update: {
          chunk_index?: number
          content?: string
          content_hash?: string
          embedding?: string
          heading?: string
          id?: string
          section?: string
          slug?: string
          token_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      docs_feedback: {
        Row: {
          app_path: string | null
          company_id: string | null
          created_at: string
          id: string
          reason: string | null
          slug: string
          user_agent: string | null
          user_id: string | null
          vote: string
        }
        Insert: {
          app_path?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          slug: string
          user_agent?: string | null
          user_id?: string | null
          vote: string
        }
        Update: {
          app_path?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          slug?: string
          user_agent?: string | null
          user_id?: string | null
          vote?: string
        }
        Relationships: [
          {
            foreignKeyName: "docs_feedback_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      early_access: {
        Row: {
          created_at: string | null
          email: string
          id: string
        }
        Insert: {
          created_at?: string | null
          email: string
          id?: string
        }
        Update: {
          created_at?: string | null
          email?: string
          id?: string
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          attachment_id: string | null
          body: string
          category: string | null
          company_id: string
          created_at: string | null
          id: string
          is_default: boolean | null
          kind: string
          name: string
          subject: string
          updated_at: string | null
        }
        Insert: {
          attachment_id?: string | null
          body?: string
          category?: string | null
          company_id: string
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          kind?: string
          name: string
          subject?: string
          updated_at?: string | null
        }
        Update: {
          attachment_id?: string | null
          body?: string
          category?: string | null
          company_id?: string
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          kind?: string
          name?: string
          subject?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_templates_attachment_id_fkey"
            columns: ["attachment_id"]
            isOneToOne: false
            referencedRelation: "company_attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback_submissions: {
        Row: {
          anything_stopping: string | null
          created_at: string
          disliked_features: string[]
          email: string | null
          feature_comment: string | null
          id: string
          improvement_wish: string | null
          liked_features: string[]
          source: string
          stopping_reason: string[] | null
          stopping_reason_other: string | null
          wants_response: boolean
        }
        Insert: {
          anything_stopping?: string | null
          created_at?: string
          disliked_features?: string[]
          email?: string | null
          feature_comment?: string | null
          id?: string
          improvement_wish?: string | null
          liked_features?: string[]
          source?: string
          stopping_reason?: string[] | null
          stopping_reason_other?: string | null
          wants_response?: boolean
        }
        Update: {
          anything_stopping?: string | null
          created_at?: string
          disliked_features?: string[]
          email?: string | null
          feature_comment?: string | null
          id?: string
          improvement_wish?: string | null
          liked_features?: string[]
          source?: string
          stopping_reason?: string[] | null
          stopping_reason_other?: string | null
          wants_response?: boolean
        }
        Relationships: []
      }
      flashing_library: {
        Row: {
          canvas_data: Json | null
          company_id: string
          created_at: string
          description: string | null
          id: string
          image_url: string
          is_default: boolean | null
          measurements: Json | null
          name: string
          updated_at: string
        }
        Insert: {
          canvas_data?: Json | null
          company_id: string
          created_at?: string
          description?: string | null
          id?: string
          image_url: string
          is_default?: boolean | null
          measurements?: Json | null
          name: string
          updated_at?: string
        }
        Update: {
          canvas_data?: Json | null
          company_id?: string
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string
          is_default?: boolean | null
          measurements?: Json | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "flashing_library_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      free_document_drafts: {
        Row: {
          consumed_at: string | null
          created_at: string
          draft_type: string
          email: string | null
          expires_at: string
          id: string
          payload: Json
        }
        Insert: {
          consumed_at?: string | null
          created_at?: string
          draft_type?: string
          email?: string | null
          expires_at?: string
          id?: string
          payload: Json
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          draft_type?: string
          email?: string | null
          expires_at?: string
          id?: string
          payload?: Json
        }
        Relationships: []
      }
      free_tool_finder_events: {
        Row: {
          clicked_position: number | null
          clicked_tool_id: string | null
          confidence_score: number | null
          created_at: string
          event_type: string
          id: string
          match_method: string
          no_match: boolean
          normalised_query: string | null
          query_category: string | null
          raw_query_sanitised: string | null
          recommended_tool_ids: string[] | null
          session_id: string
        }
        Insert: {
          clicked_position?: number | null
          clicked_tool_id?: string | null
          confidence_score?: number | null
          created_at?: string
          event_type?: string
          id?: string
          match_method?: string
          no_match?: boolean
          normalised_query?: string | null
          query_category?: string | null
          raw_query_sanitised?: string | null
          recommended_tool_ids?: string[] | null
          session_id: string
        }
        Update: {
          clicked_position?: number | null
          clicked_tool_id?: string | null
          confidence_score?: number | null
          created_at?: string
          event_type?: string
          id?: string
          match_method?: string
          no_match?: boolean
          normalised_query?: string | null
          query_category?: string | null
          raw_query_sanitised?: string | null
          recommended_tool_ids?: string[] | null
          session_id?: string
        }
        Relationships: []
      }
      free_tool_roof_components: {
        Row: {
          component_kind: string
          created_at: string
          currency: string
          description: string | null
          id: string
          is_active: boolean
          labour_rate: number
          labour_unit: string
          name: string
          pack_price: number | null
          pack_size: number | null
          pitch_type: string
          price_per_unit: number
          pricing_strategy: string
          sort_order: number
          suggested_waste_percent: number
          takeoff_slot: string | null
          tenant_id: string | null
          unit: string
          updated_at: string
        }
        Insert: {
          component_kind: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          is_active?: boolean
          labour_rate?: number
          labour_unit?: string
          name: string
          pack_price?: number | null
          pack_size?: number | null
          pitch_type?: string
          price_per_unit?: number
          pricing_strategy?: string
          sort_order?: number
          suggested_waste_percent?: number
          takeoff_slot?: string | null
          tenant_id?: string | null
          unit?: string
          updated_at?: string
        }
        Update: {
          component_kind?: string
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          is_active?: boolean
          labour_rate?: number
          labour_unit?: string
          name?: string
          pack_price?: number | null
          pack_size?: number | null
          pitch_type?: string
          price_per_unit?: number
          pricing_strategy?: string
          sort_order?: number
          suggested_waste_percent?: number
          takeoff_slot?: string | null
          tenant_id?: string | null
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      free_tool_usage: {
        Row: {
          created_at: string
          document_type: string
          has_app_account: boolean
          id: string
          ip_address: string | null
          parse_mode: string
          tier: number
          tool_code: string
          tool_name: string
          user_email: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          document_type: string
          has_app_account?: boolean
          id?: string
          ip_address?: string | null
          parse_mode: string
          tier: number
          tool_code: string
          tool_name: string
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          document_type?: string
          has_app_account?: boolean
          id?: string
          ip_address?: string | null
          parse_mode?: string
          tier?: number
          tool_code?: string
          tool_name?: string
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      growth_briefs: {
        Row: {
          date: string
          generated_at: string | null
          id: string
          metrics_snapshot: Json | null
          narrative: string | null
          recommendations: Json | null
        }
        Insert: {
          date: string
          generated_at?: string | null
          id?: string
          metrics_snapshot?: Json | null
          narrative?: string | null
          recommendations?: Json | null
        }
        Update: {
          date?: string
          generated_at?: string | null
          id?: string
          metrics_snapshot?: Json | null
          narrative?: string | null
          recommendations?: Json | null
        }
        Relationships: []
      }
      insight_email_leads: {
        Row: {
          created_at: string | null
          email: string
          id: string
          insight_next_move: string | null
          insight_text: string | null
          insight_title: string | null
          marketing_consent: boolean | null
        }
        Insert: {
          created_at?: string | null
          email: string
          id?: string
          insight_next_move?: string | null
          insight_text?: string | null
          insight_title?: string | null
          marketing_consent?: boolean | null
        }
        Update: {
          created_at?: string | null
          email?: string
          id?: string
          insight_next_move?: string | null
          insight_text?: string | null
          insight_title?: string | null
          marketing_consent?: boolean | null
        }
        Relationships: []
      }
      integration_credentials: {
        Row: {
          created_at: string
          credential_type: string
          encrypted_payload: string
          expires_at: string | null
          id: string
          integration_id: string
          last_rotated_at: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          credential_type: string
          encrypted_payload: string
          expires_at?: string | null
          id?: string
          integration_id: string
          last_rotated_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          credential_type?: string
          encrypted_payload?: string
          expires_at?: string | null
          id?: string
          integration_id?: string
          last_rotated_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_credentials_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_export_attempts: {
        Row: {
          attempt_number: number
          created_at: string
          duration_ms: number | null
          error_class: string | null
          error_summary: string | null
          export_id: string
          id: string
          provider_request_id: string | null
          request_summary: Json | null
          response_status: number | null
          response_summary: Json | null
          step: string
        }
        Insert: {
          attempt_number?: number
          created_at?: string
          duration_ms?: number | null
          error_class?: string | null
          error_summary?: string | null
          export_id: string
          id?: string
          provider_request_id?: string | null
          request_summary?: Json | null
          response_status?: number | null
          response_summary?: Json | null
          step: string
        }
        Update: {
          attempt_number?: number
          created_at?: string
          duration_ms?: number | null
          error_class?: string | null
          error_summary?: string | null
          export_id?: string
          id?: string
          provider_request_id?: string | null
          request_summary?: Json | null
          response_status?: number | null
          response_summary?: Json | null
          step?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_export_attempts_export_id_fkey"
            columns: ["export_id"]
            isOneToOne: false
            referencedRelation: "integration_exports"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_exports: {
        Row: {
          company_id: string
          completed_at: string | null
          created_by: string | null
          error_code: string | null
          error_summary: string | null
          event_type: string
          id: string
          idempotency_key: string
          integration_id: string
          next_retry_at: string | null
          payload: Json | null
          payload_version: string
          queued_at: string
          retry_count: number
          scope_overrides: Json | null
          source_id: string
          source_revision: number
          source_type: string
          started_at: string | null
          status: string
        }
        Insert: {
          company_id: string
          completed_at?: string | null
          created_by?: string | null
          error_code?: string | null
          error_summary?: string | null
          event_type?: string
          id?: string
          idempotency_key: string
          integration_id: string
          next_retry_at?: string | null
          payload?: Json | null
          payload_version?: string
          queued_at?: string
          retry_count?: number
          scope_overrides?: Json | null
          source_id: string
          source_revision?: number
          source_type?: string
          started_at?: string | null
          status?: string
        }
        Update: {
          company_id?: string
          completed_at?: string | null
          created_by?: string | null
          error_code?: string | null
          error_summary?: string | null
          event_type?: string
          id?: string
          idempotency_key?: string
          integration_id?: string
          next_retry_at?: string | null
          payload?: Json | null
          payload_version?: string
          queued_at?: string
          retry_count?: number
          scope_overrides?: Json | null
          source_id?: string
          source_revision?: number
          source_type?: string
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_exports_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_exports_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_external_records: {
        Row: {
          company_id: string
          created_at: string
          external_id: string
          external_type: string
          external_url: string | null
          id: string
          integration_id: string
          last_synced_revision: number | null
          source_id: string
          source_type: string
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          external_id: string
          external_type: string
          external_url?: string | null
          id?: string
          integration_id: string
          last_synced_revision?: number | null
          source_id: string
          source_type?: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          external_id?: string
          external_type?: string
          external_url?: string | null
          id?: string
          integration_id?: string
          last_synced_revision?: number | null
          source_id?: string
          source_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_external_records_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_external_records_integration_id_fkey"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      integrations: {
        Row: {
          company_id: string
          config: Json
          connection_status: string
          created_at: string
          data_scopes: Json
          enabled: boolean
          id: string
          last_validated_at: string | null
          provider: string
          updated_at: string
        }
        Insert: {
          company_id: string
          config?: Json
          connection_status?: string
          created_at?: string
          data_scopes?: Json
          enabled?: boolean
          id?: string
          last_validated_at?: string | null
          provider: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          config?: Json
          connection_status?: string
          created_at?: string
          data_scopes?: Json
          enabled?: boolean
          id?: string
          last_validated_at?: string | null
          provider?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "integrations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_activity: {
        Row: {
          company_id: string
          created_at: string
          event_type: string
          id: string
          invoice_id: string
          metadata: Json | null
        }
        Insert: {
          company_id: string
          created_at?: string
          event_type: string
          id?: string
          invoice_id: string
          metadata?: Json | null
        }
        Update: {
          company_id?: string
          created_at?: string
          event_type?: string
          id?: string
          invoice_id?: string
          metadata?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_activity_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_activity_invoice_company_fk"
            columns: ["invoice_id", "company_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "invoice_activity_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_disputes: {
        Row: {
          company_id: string
          created_at: string
          id: string
          invoice_id: string
          message: string
          reason: string
          recipient_email: string | null
          recipient_name: string
          resolved_at: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          invoice_id: string
          message?: string
          reason?: string
          recipient_email?: string | null
          recipient_name?: string
          resolved_at?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          invoice_id?: string
          message?: string
          reason?: string
          recipient_email?: string | null
          recipient_name?: string
          resolved_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_disputes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_disputes_invoice_company_fk"
            columns: ["invoice_id", "company_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "invoice_disputes_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_lines: {
        Row: {
          company_id: string
          created_at: string
          description: string | null
          id: string
          include_in_total: boolean
          invoice_id: string
          is_visible: boolean
          line_source_type: string
          line_total: number
          quantity: number
          show_description: boolean
          show_price: boolean
          show_quantity: boolean
          sort_order: number
          source_id: string | null
          title: string
          unit: string
          unit_price: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          description?: string | null
          id?: string
          include_in_total?: boolean
          invoice_id: string
          is_visible?: boolean
          line_source_type?: string
          line_total?: number
          quantity?: number
          show_description?: boolean
          show_price?: boolean
          show_quantity?: boolean
          sort_order?: number
          source_id?: string | null
          title?: string
          unit?: string
          unit_price?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          description?: string | null
          id?: string
          include_in_total?: boolean
          invoice_id?: string
          is_visible?: boolean
          line_source_type?: string
          line_total?: number
          quantity?: number
          show_description?: boolean
          show_price?: boolean
          show_quantity?: boolean
          sort_order?: number
          source_id?: string | null
          title?: string
          unit?: string
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lines_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_lines_invoice_company_fk"
            columns: ["invoice_id", "company_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "invoice_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_number_sequences: {
        Row: {
          company_id: string
          created_at: string
          next_number: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          next_number?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          next_number?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_number_sequences_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_templates: {
        Row: {
          company_address: string | null
          company_email: string | null
          company_id: string
          company_logo_url: string | null
          company_name: string | null
          company_phone: string | null
          created_at: string
          default_notes: string | null
          default_terms: string | null
          footer_text: string | null
          id: string
          name: string
          payment_account_name: string | null
          payment_account_number: string | null
          payment_bank_name: string | null
          payment_link: string | null
          payment_sort_code: string | null
          updated_at: string
        }
        Insert: {
          company_address?: string | null
          company_email?: string | null
          company_id: string
          company_logo_url?: string | null
          company_name?: string | null
          company_phone?: string | null
          created_at?: string
          default_notes?: string | null
          default_terms?: string | null
          footer_text?: string | null
          id?: string
          name?: string
          payment_account_name?: string | null
          payment_account_number?: string | null
          payment_bank_name?: string | null
          payment_link?: string | null
          payment_sort_code?: string | null
          updated_at?: string
        }
        Update: {
          company_address?: string | null
          company_email?: string | null
          company_id?: string
          company_logo_url?: string | null
          company_name?: string | null
          company_phone?: string | null
          created_at?: string
          default_notes?: string | null
          default_terms?: string | null
          footer_text?: string | null
          id?: string
          name?: string
          payment_account_name?: string | null
          payment_account_number?: string | null
          payment_bank_name?: string | null
          payment_link?: string | null
          payment_sort_code?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          business_snapshot: Json
          cancelled_at: string | null
          company_id: string
          cq_company_address: string | null
          cq_company_email: string | null
          cq_company_logo_url: string | null
          cq_company_name: string | null
          cq_company_phone: string | null
          cq_footer_text: string | null
          created_at: string
          currency: string
          customer_email: string | null
          customer_name: string
          customer_snapshot: Json
          discount_total: number
          disputed_at: string | null
          due_date: string | null
          hide_line_prices: boolean
          hide_totals: boolean
          id: string
          invoice_date: string
          invoice_number: string
          notes: string | null
          paid_at: string | null
          payment_details: Json | null
          payment_reference: string
          payment_reported_at: string | null
          public_token: string
          sent_at: string | null
          source_id: string | null
          source_type: string
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal: number
          tax_total: number
          template_id: string | null
          terms: string | null
          total: number
          updated_at: string
          user_id: string | null
          viewed_at: string | null
        }
        Insert: {
          business_snapshot?: Json
          cancelled_at?: string | null
          company_id: string
          cq_company_address?: string | null
          cq_company_email?: string | null
          cq_company_logo_url?: string | null
          cq_company_name?: string | null
          cq_company_phone?: string | null
          cq_footer_text?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          customer_name?: string
          customer_snapshot?: Json
          discount_total?: number
          disputed_at?: string | null
          due_date?: string | null
          hide_line_prices?: boolean
          hide_totals?: boolean
          id?: string
          invoice_date?: string
          invoice_number: string
          notes?: string | null
          paid_at?: string | null
          payment_details?: Json | null
          payment_reference: string
          payment_reported_at?: string | null
          public_token?: string
          sent_at?: string | null
          source_id?: string | null
          source_type?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal?: number
          tax_total?: number
          template_id?: string | null
          terms?: string | null
          total?: number
          updated_at?: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Update: {
          business_snapshot?: Json
          cancelled_at?: string | null
          company_id?: string
          cq_company_address?: string | null
          cq_company_email?: string | null
          cq_company_logo_url?: string | null
          cq_company_name?: string | null
          cq_company_phone?: string | null
          cq_footer_text?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          customer_name?: string
          customer_snapshot?: Json
          discount_total?: number
          disputed_at?: string | null
          due_date?: string | null
          hide_line_prices?: boolean
          hide_totals?: boolean
          id?: string
          invoice_date?: string
          invoice_number?: string
          notes?: string | null
          paid_at?: string | null
          payment_details?: Json | null
          payment_reference?: string
          payment_reported_at?: string | null
          public_token?: string
          sent_at?: string | null
          source_id?: string | null
          source_type?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal?: number
          tax_total?: number
          template_id?: string | null
          terms?: string | null
          total?: number
          updated_at?: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "invoice_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      labor_sheet_lines: {
        Row: {
          created_at: string
          custom_amount: number
          custom_text: string
          id: string
          include_in_total: boolean
          is_visible: boolean
          line_type: string
          quote_component_id: string | null
          quote_id: string
          show_price: boolean
          show_units: boolean
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          custom_amount?: number
          custom_text: string
          id?: string
          include_in_total?: boolean
          is_visible?: boolean
          line_type: string
          quote_component_id?: string | null
          quote_id: string
          show_price?: boolean
          show_units?: boolean
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          custom_amount?: number
          custom_text?: string
          id?: string
          include_in_total?: boolean
          is_visible?: boolean
          line_type?: string
          quote_component_id?: string | null
          quote_id?: string
          show_price?: boolean
          show_units?: boolean
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "labor_sheet_lines_quote_component_id_fkey"
            columns: ["quote_component_id"]
            isOneToOne: false
            referencedRelation: "quote_components"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "labor_sheet_lines_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          created_at: string
          current_page_at_signup: string | null
          email: string
          first_page_seen: string | null
          form_type: string | null
          id: string
          landing_page: string | null
          ref: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        Insert: {
          created_at?: string
          current_page_at_signup?: string | null
          email: string
          first_page_seen?: string | null
          form_type?: string | null
          id?: string
          landing_page?: string | null
          ref?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Update: {
          created_at?: string
          current_page_at_signup?: string | null
          email?: string
          first_page_seen?: string | null
          form_type?: string | null
          id?: string
          landing_page?: string | null
          ref?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Relationships: []
      }
      marketing_suppressions: {
        Row: {
          created_at: string
          email: string
          id: string
          source: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          source?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          source?: string
        }
        Relationships: []
      }
      material_order_lines: {
        Row: {
          component_id: string | null
          created_at: string
          entry_mode: string | null
          flashing_id: string | null
          flashing_image_url: string | null
          id: string
          item_name: string
          item_notes: string | null
          length_unit: string | null
          lengths: Json | null
          measurement_display: string | null
          order_id: string
          priced_quantity: number | null
          quantity: number | null
          show_component_name: boolean | null
          show_flashing_image: boolean | null
          show_measurements: boolean | null
          sort_order: number
          unit: string | null
        }
        Insert: {
          component_id?: string | null
          created_at?: string
          entry_mode?: string | null
          flashing_id?: string | null
          flashing_image_url?: string | null
          id?: string
          item_name: string
          item_notes?: string | null
          length_unit?: string | null
          lengths?: Json | null
          measurement_display?: string | null
          order_id: string
          priced_quantity?: number | null
          quantity?: number | null
          show_component_name?: boolean | null
          show_flashing_image?: boolean | null
          show_measurements?: boolean | null
          sort_order?: number
          unit?: string | null
        }
        Update: {
          component_id?: string | null
          created_at?: string
          entry_mode?: string | null
          flashing_id?: string | null
          flashing_image_url?: string | null
          id?: string
          item_name?: string
          item_notes?: string | null
          length_unit?: string | null
          lengths?: Json | null
          measurement_display?: string | null
          order_id?: string
          priced_quantity?: number | null
          quantity?: number | null
          show_component_name?: boolean | null
          show_flashing_image?: boolean | null
          show_measurements?: boolean | null
          sort_order?: number
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "material_order_lines_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_order_lines_flashing_id_fkey"
            columns: ["flashing_id"]
            isOneToOne: false
            referencedRelation: "flashing_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      material_order_responses: {
        Row: {
          action: string
          body: string | null
          company_id: string
          created_at: string
          id: string
          ip: string | null
          order_id: string
          user_agent: string | null
        }
        Insert: {
          action: string
          body?: string | null
          company_id: string
          created_at?: string
          id?: string
          ip?: string | null
          order_id: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          body?: string | null
          company_id?: string
          created_at?: string
          id?: string
          ip?: string | null
          order_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "material_order_responses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_order_responses_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      material_order_templates: {
        Row: {
          company_id: string
          created_at: string
          default_colours: string[] | null
          default_contact_details: string | null
          default_contact_person: string | null
          default_delivery_address: string | null
          default_from_company: string | null
          default_header_notes: string | null
          default_logo_url: string | null
          default_order_type: string | null
          default_reference: string | null
          default_supplier_contact: string | null
          default_supplier_email: string | null
          default_supplier_name: string | null
          default_supplier_phone: string | null
          description: string | null
          id: string
          is_active: boolean | null
          name: string
          sort_order: number | null
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          default_colours?: string[] | null
          default_contact_details?: string | null
          default_contact_person?: string | null
          default_delivery_address?: string | null
          default_from_company?: string | null
          default_header_notes?: string | null
          default_logo_url?: string | null
          default_order_type?: string | null
          default_reference?: string | null
          default_supplier_contact?: string | null
          default_supplier_email?: string | null
          default_supplier_name?: string | null
          default_supplier_phone?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          sort_order?: number | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          default_colours?: string[] | null
          default_contact_details?: string | null
          default_contact_person?: string | null
          default_delivery_address?: string | null
          default_from_company?: string | null
          default_header_notes?: string | null
          default_logo_url?: string | null
          default_order_type?: string | null
          default_reference?: string | null
          default_supplier_contact?: string | null
          default_supplier_email?: string | null
          default_supplier_name?: string | null
          default_supplier_phone?: string | null
          description?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          sort_order?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "material_order_templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      material_orders: {
        Row: {
          acceptance_token: string | null
          acceptance_token_expires_at: string | null
          changes_requested_at: string | null
          colours: string | null
          company_id: string
          confirmed_at: string | null
          contact_details: string | null
          contact_person: string | null
          created_at: string
          declined_at: string | null
          delivery_address: string | null
          delivery_date: string | null
          from_company: string | null
          header_notes: string | null
          id: string
          info_requested_at: string | null
          is_sent: boolean | null
          job_colours: string[] | null
          job_name: string | null
          last_supplier_response_at: string | null
          layout_mode: string | null
          line_by_line_data: Json | null
          logo_url: string | null
          order_date: string | null
          order_number: string
          order_type: string | null
          pdf_url: string | null
          quote_id: string | null
          reference: string | null
          status: string
          supplier_contact: string | null
          supplier_name: string | null
          template_id: string | null
          to_supplier: string | null
          updated_at: string
          viewed_at: string | null
        }
        Insert: {
          acceptance_token?: string | null
          acceptance_token_expires_at?: string | null
          changes_requested_at?: string | null
          colours?: string | null
          company_id: string
          confirmed_at?: string | null
          contact_details?: string | null
          contact_person?: string | null
          created_at?: string
          declined_at?: string | null
          delivery_address?: string | null
          delivery_date?: string | null
          from_company?: string | null
          header_notes?: string | null
          id?: string
          info_requested_at?: string | null
          is_sent?: boolean | null
          job_colours?: string[] | null
          job_name?: string | null
          last_supplier_response_at?: string | null
          layout_mode?: string | null
          line_by_line_data?: Json | null
          logo_url?: string | null
          order_date?: string | null
          order_number: string
          order_type?: string | null
          pdf_url?: string | null
          quote_id?: string | null
          reference?: string | null
          status?: string
          supplier_contact?: string | null
          supplier_name?: string | null
          template_id?: string | null
          to_supplier?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          acceptance_token?: string | null
          acceptance_token_expires_at?: string | null
          changes_requested_at?: string | null
          colours?: string | null
          company_id?: string
          confirmed_at?: string | null
          contact_details?: string | null
          contact_person?: string | null
          created_at?: string
          declined_at?: string | null
          delivery_address?: string | null
          delivery_date?: string | null
          from_company?: string | null
          header_notes?: string | null
          id?: string
          info_requested_at?: string | null
          is_sent?: boolean | null
          job_colours?: string[] | null
          job_name?: string | null
          last_supplier_response_at?: string | null
          layout_mode?: string | null
          line_by_line_data?: Json | null
          logo_url?: string | null
          order_date?: string | null
          order_number?: string
          order_type?: string | null
          pdf_url?: string | null
          quote_id?: string | null
          reference?: string | null
          status?: string
          supplier_contact?: string | null
          supplier_name?: string | null
          template_id?: string | null
          to_supplier?: string | null
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "material_orders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_orders_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_orders_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "material_order_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attachments: {
        Row: {
          access_token: string | null
          company_id: string
          created_at: string
          display_name: string
          id: string
          library_attachment_id: string | null
          order_id: string | null
          quote_file_id: string | null
          quote_id: string | null
        }
        Insert: {
          access_token?: string | null
          company_id: string
          created_at?: string
          display_name: string
          id?: string
          library_attachment_id?: string | null
          order_id?: string | null
          quote_file_id?: string | null
          quote_id?: string | null
        }
        Update: {
          access_token?: string | null
          company_id?: string
          created_at?: string
          display_name?: string
          id?: string
          library_attachment_id?: string | null
          order_id?: string | null
          quote_file_id?: string | null
          quote_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_library_attachment_id_fkey"
            columns: ["library_attachment_id"]
            isOneToOne: false
            referencedRelation: "company_attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_quote_file_id_fkey"
            columns: ["quote_file_id"]
            isOneToOne: false
            referencedRelation: "quote_files"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      message_suppressions: {
        Row: {
          company_id: string
          created_at: string
          email: string
          id: string
          reason: string | null
          source_message_id: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          email: string
          id?: string
          reason?: string | null
          source_message_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          email?: string
          id?: string
          reason?: string | null
          source_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_suppressions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_suppressions_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "outbound_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_message_replies: {
        Row: {
          action: string
          body: string | null
          company_id: string
          created_at: string
          id: string
          ip: string | null
          message_id: string
          user_agent: string | null
        }
        Insert: {
          action: string
          body?: string | null
          company_id: string
          created_at?: string
          id?: string
          ip?: string | null
          message_id: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          body?: string | null
          company_id?: string
          created_at?: string
          id?: string
          ip?: string | null
          message_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "outbound_message_replies_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_message_replies_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "outbound_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_messages: {
        Row: {
          body: string
          company_id: string
          created_at: string
          id: string
          kind: string
          opened_at: string | null
          recipient_email: string
          recipient_name: string | null
          related_invoice_id: string | null
          related_order_id: string | null
          related_quote_id: string | null
          replied_at: string | null
          reply_token: string
          send_error: string | null
          sender_user_id: string
          sent_at: string | null
          status: string
          subject: string
          template_id: string | null
        }
        Insert: {
          body: string
          company_id: string
          created_at?: string
          id?: string
          kind: string
          opened_at?: string | null
          recipient_email: string
          recipient_name?: string | null
          related_invoice_id?: string | null
          related_order_id?: string | null
          related_quote_id?: string | null
          replied_at?: string | null
          reply_token: string
          send_error?: string | null
          sender_user_id: string
          sent_at?: string | null
          status?: string
          subject: string
          template_id?: string | null
        }
        Update: {
          body?: string
          company_id?: string
          created_at?: string
          id?: string
          kind?: string
          opened_at?: string | null
          recipient_email?: string
          recipient_name?: string | null
          related_invoice_id?: string | null
          related_order_id?: string | null
          related_quote_id?: string | null
          replied_at?: string | null
          reply_token?: string
          send_error?: string | null
          sender_user_id?: string
          sent_at?: string | null
          status?: string
          subject?: string
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "outbound_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_messages_related_invoice_id_fkey"
            columns: ["related_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_messages_related_order_id_fkey"
            columns: ["related_order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_messages_related_quote_id_fkey"
            columns: ["related_quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_messages_sender_user_id_fkey"
            columns: ["sender_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_messages_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      qbo_connections: {
        Row: {
          access_expires_at: string
          access_token: string
          company_id: string
          company_name: string | null
          created_at: string
          environment: string
          id: string
          realm_id: string
          refresh_expires_at: string | null
          refresh_token: string
          updated_at: string
        }
        Insert: {
          access_expires_at: string
          access_token: string
          company_id: string
          company_name?: string | null
          created_at?: string
          environment?: string
          id?: string
          realm_id: string
          refresh_expires_at?: string | null
          refresh_token: string
          updated_at?: string
        }
        Update: {
          access_expires_at?: string
          access_token?: string
          company_id?: string
          company_name?: string | null
          created_at?: string
          environment?: string
          id?: string
          realm_id?: string
          refresh_expires_at?: string | null
          refresh_token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qbo_connections_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_component_entries: {
        Row: {
          combined_from: Json | null
          created_at: string
          entry_inputs: Json | null
          id: string
          is_combined: boolean
          page_id: string | null
          pitch_degrees: number | null
          quote_component_id: string
          raw_value: number
          sort_order: number
          value_after_waste: number
        }
        Insert: {
          combined_from?: Json | null
          created_at?: string
          entry_inputs?: Json | null
          id?: string
          is_combined?: boolean
          page_id?: string | null
          pitch_degrees?: number | null
          quote_component_id: string
          raw_value: number
          sort_order?: number
          value_after_waste: number
        }
        Update: {
          combined_from?: Json | null
          created_at?: string
          entry_inputs?: Json | null
          id?: string
          is_combined?: boolean
          page_id?: string | null
          pitch_degrees?: number | null
          quote_component_id?: string
          raw_value?: number
          sort_order?: number
          value_after_waste?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_component_entries_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "takeoff_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_component_entries_quote_component_id_fkey"
            columns: ["quote_component_id"]
            isOneToOne: false
            referencedRelation: "quote_components"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_components: {
        Row: {
          calc_audit: Json | null
          calc_pitch_degrees: number | null
          calc_pitch_factor: number | null
          calc_raw_value: number | null
          component_library_id: string | null
          component_type: Database["public"]["Enums"]["component_type"]
          created_at: string
          custom_pitch_degrees: number | null
          final_quantity: number | null
          final_value: number | null
          id: string
          input_mode: Database["public"]["Enums"]["input_mode"]
          is_customer_visible: boolean
          is_pitch_overridden: boolean
          is_quantity_overridden: boolean
          is_rate_overridden: boolean
          is_waste_overridden: boolean
          labour_cost: number
          labour_rate: number
          material_cost: number
          material_rate: number
          measurement_type: Database["public"]["Enums"]["measurement_type"]
          name: string
          pack_size_snapshot: number | null
          quantity_display: string | null
          cover_width_mm: number | null
          pitch_type: Database["public"]["Enums"]["pitch_type"]
          priced_quantity: number | null
          pricing_unit: string | null
          quote_id: string
          quote_roof_area_id: string | null
          sort_order: number
          template_component_id: string | null
          updated_at: string
          use_custom_pitch: boolean
          waste_fixed: number
          waste_percent: number
          waste_type: Database["public"]["Enums"]["waste_type"]
          pricing_setup_practice_snapshot: boolean
        }
        Insert: {
          calc_audit?: Json | null
          calc_pitch_degrees?: number | null
          calc_pitch_factor?: number | null
          calc_raw_value?: number | null
          component_library_id?: string | null
          component_type?: Database["public"]["Enums"]["component_type"]
          created_at?: string
          custom_pitch_degrees?: number | null
          final_quantity?: number | null
          final_value?: number | null
          id?: string
          input_mode?: Database["public"]["Enums"]["input_mode"]
          is_customer_visible?: boolean
          is_pitch_overridden?: boolean
          is_quantity_overridden?: boolean
          is_rate_overridden?: boolean
          is_waste_overridden?: boolean
          labour_cost?: number
          labour_rate?: number
          material_cost?: number
          material_rate?: number
          measurement_type: Database["public"]["Enums"]["measurement_type"]
          name: string
          pack_size_snapshot?: number | null
          quantity_display?: string | null
          cover_width_mm?: number | null
          pitch_type?: Database["public"]["Enums"]["pitch_type"]
          priced_quantity?: number | null
          pricing_unit?: string | null
          quote_id: string
          quote_roof_area_id?: string | null
          sort_order?: number
          template_component_id?: string | null
          updated_at?: string
          use_custom_pitch?: boolean
          waste_fixed?: number
          waste_percent?: number
          waste_type?: Database["public"]["Enums"]["waste_type"]
          pricing_setup_practice_snapshot?: boolean
        }
        Update: {
          calc_audit?: Json | null
          calc_pitch_degrees?: number | null
          calc_pitch_factor?: number | null
          calc_raw_value?: number | null
          component_library_id?: string | null
          component_type?: Database["public"]["Enums"]["component_type"]
          created_at?: string
          custom_pitch_degrees?: number | null
          final_quantity?: number | null
          final_value?: number | null
          id?: string
          input_mode?: Database["public"]["Enums"]["input_mode"]
          is_customer_visible?: boolean
          is_pitch_overridden?: boolean
          is_quantity_overridden?: boolean
          is_rate_overridden?: boolean
          is_waste_overridden?: boolean
          labour_cost?: number
          labour_rate?: number
          material_cost?: number
          material_rate?: number
          measurement_type?: Database["public"]["Enums"]["measurement_type"]
          name?: string
          pack_size_snapshot?: number | null
          quantity_display?: string | null
          cover_width_mm?: number | null
          pitch_type?: Database["public"]["Enums"]["pitch_type"]
          priced_quantity?: number | null
          pricing_unit?: string | null
          quote_id?: string
          quote_roof_area_id?: string | null
          sort_order?: number
          template_component_id?: string | null
          updated_at?: string
          use_custom_pitch?: boolean
          waste_fixed?: number
          waste_percent?: number
          waste_type?: Database["public"]["Enums"]["waste_type"]
          pricing_setup_practice_snapshot?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_components_component_library_id_fkey"
            columns: ["component_library_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_components_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_components_quote_roof_area_id_fkey"
            columns: ["quote_roof_area_id"]
            isOneToOne: false
            referencedRelation: "quote_roof_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_components_template_component_id_fkey"
            columns: ["template_component_id"]
            isOneToOne: false
            referencedRelation: "template_components"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_files: {
        Row: {
          company_id: string
          description: string | null
          file_name: string
          file_size: number
          file_type: string
          id: string
          mime_type: string
          quote_id: string | null
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          company_id: string
          description?: string | null
          file_name: string
          file_size: number
          file_type: string
          id?: string
          mime_type: string
          quote_id?: string | null
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          company_id?: string
          description?: string | null
          file_name?: string
          file_size?: number
          file_type?: string
          id?: string
          mime_type?: string
          quote_id?: string | null
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_files_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_files_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_notes: {
        Row: {
          body: string
          company_id: string
          created_at: string
          created_by_user_id: string | null
          id: string
          quote_id: string
          title: string
          updated_at: string
        }
        Insert: {
          body?: string
          company_id: string
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          quote_id: string
          title?: string
          updated_at?: string
        }
        Update: {
          body?: string
          company_id?: string
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          quote_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_notes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_notes_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_notes_quote_company_fk"
            columns: ["quote_id", "company_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id", "company_id"]
          },
          {
            foreignKeyName: "quote_notes_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_number_sequences: {
        Row: {
          company_id: string
          created_at: string
          next_number: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          next_number?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          next_number?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_number_sequences_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_revision_requests: {
        Row: {
          company_id: string
          created_at: string
          customer_email: string | null
          customer_name: string | null
          id: string
          notes: string
          quote_id: string
          resolved_at: string | null
          resolved_by_user_id: string | null
          source_state: string
        }
        Insert: {
          company_id: string
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          id?: string
          notes: string
          quote_id: string
          resolved_at?: string | null
          resolved_by_user_id?: string | null
          source_state?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          id?: string
          notes?: string
          quote_id?: string
          resolved_at?: string | null
          resolved_by_user_id?: string | null
          source_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_revision_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_revision_requests_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_revision_requests_resolved_by_user_id_fkey"
            columns: ["resolved_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_roof_area_entries: {
        Row: {
          created_at: string | null
          id: string
          length_m: number
          page_id: string | null
          pitch_degrees: number | null
          quote_roof_area_id: string
          sort_order: number | null
          source: string
          sqm: number
          updated_at: string | null
          width_m: number
        }
        Insert: {
          created_at?: string | null
          id?: string
          length_m: number
          page_id?: string | null
          pitch_degrees?: number | null
          quote_roof_area_id: string
          sort_order?: number | null
          source?: string
          sqm: number
          updated_at?: string | null
          width_m: number
        }
        Update: {
          created_at?: string | null
          id?: string
          length_m?: number
          page_id?: string | null
          pitch_degrees?: number | null
          quote_roof_area_id?: string
          sort_order?: number | null
          source?: string
          sqm?: number
          updated_at?: string | null
          width_m?: number
        }
        Relationships: [
          {
            foreignKeyName: "quote_roof_area_entries_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "takeoff_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_roof_area_entries_quote_roof_area_id_fkey"
            columns: ["quote_roof_area_id"]
            isOneToOne: false
            referencedRelation: "quote_roof_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_roof_areas: {
        Row: {
          calc_length_m: number | null
          calc_pitch_degrees: number | null
          calc_plan_sqm: number | null
          calc_width_m: number | null
          computed_sqm: number | null
          created_at: string
          final_value_sqm: number | null
          id: string
          input_mode: Database["public"]["Enums"]["input_mode"]
          is_locked: boolean | null
          label: string
          quote_id: string
          sort_order: number
          template_roof_area_id: string | null
          updated_at: string
        }
        Insert: {
          calc_length_m?: number | null
          calc_pitch_degrees?: number | null
          calc_plan_sqm?: number | null
          calc_width_m?: number | null
          computed_sqm?: number | null
          created_at?: string
          final_value_sqm?: number | null
          id?: string
          input_mode?: Database["public"]["Enums"]["input_mode"]
          is_locked?: boolean | null
          label: string
          quote_id: string
          sort_order?: number
          template_roof_area_id?: string | null
          updated_at?: string
        }
        Update: {
          calc_length_m?: number | null
          calc_pitch_degrees?: number | null
          calc_plan_sqm?: number | null
          calc_width_m?: number | null
          computed_sqm?: number | null
          created_at?: string
          final_value_sqm?: number | null
          id?: string
          input_mode?: Database["public"]["Enums"]["input_mode"]
          is_locked?: boolean | null
          label?: string
          quote_id?: string
          sort_order?: number
          template_roof_area_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_roof_areas_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_roof_areas_template_roof_area_id_fkey"
            columns: ["template_roof_area_id"]
            isOneToOne: false
            referencedRelation: "template_roof_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_takeoff_measurements: {
        Row: {
          canvas_points: Json | null
          company_id: string
          component_library_id: string | null
          created_at: string | null
          entry_inputs: Json | null
          id: string
          is_visible: boolean | null
          measurement_type: string
          measurement_unit: string
          measurement_value: number
          page_id: string | null
          quote_id: string
          quote_roof_area_id: string | null
          source_geometry_id: string | null
          unassigned: boolean
          updated_at: string | null
        }
        Insert: {
          canvas_points?: Json | null
          company_id: string
          component_library_id?: string | null
          created_at?: string | null
          entry_inputs?: Json | null
          id?: string
          is_visible?: boolean | null
          measurement_type: string
          measurement_unit: string
          measurement_value: number
          page_id?: string | null
          quote_id: string
          quote_roof_area_id?: string | null
          source_geometry_id?: string | null
          unassigned?: boolean
          updated_at?: string | null
        }
        Update: {
          canvas_points?: Json | null
          company_id?: string
          component_library_id?: string | null
          created_at?: string | null
          entry_inputs?: Json | null
          id?: string
          is_visible?: boolean | null
          measurement_type?: string
          measurement_unit?: string
          measurement_value?: number
          page_id?: string | null
          quote_id?: string
          quote_roof_area_id?: string | null
          source_geometry_id?: string | null
          unassigned?: boolean
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quote_takeoff_measurements_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_takeoff_measurements_component_library_id_fkey"
            columns: ["component_library_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_takeoff_measurements_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "takeoff_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_takeoff_measurements_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_takeoff_measurements_quote_roof_area_id_fkey"
            columns: ["quote_roof_area_id"]
            isOneToOne: false
            referencedRelation: "quote_roof_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_taxes: {
        Row: {
          created_at: string
          id: string
          include_in_labor: boolean
          include_in_quote: boolean
          name: string
          quote_id: string
          rate_percent: number
          sort_order: number
          source_tax_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          include_in_labor?: boolean
          include_in_quote?: boolean
          name: string
          quote_id: string
          rate_percent?: number
          sort_order?: number
          source_tax_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          include_in_labor?: boolean
          include_in_quote?: boolean
          name?: string
          quote_id?: string
          rate_percent?: number
          sort_order?: number
          source_tax_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_taxes_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_taxes_source_tax_id_fkey"
            columns: ["source_tax_id"]
            isOneToOne: false
            referencedRelation: "company_taxes"
            referencedColumns: ["id"]
          },
        ]
      }
      quotes: {
        Row: {
          acceptance_token: string | null
          acceptance_token_expires_at: string | null
          accepted_at: string | null
          company_id: string
          component_collection_id: string | null
          cq_company_address: string | null
          cq_company_email: string | null
          cq_company_logo_url: string | null
          cq_company_name: string | null
          cq_company_phone: string | null
          cq_footer_text: string | null
          created_at: string
          created_by_email: string | null
          created_by_user_id: string | null
          currency: string | null
          customer_email: string | null
          customer_name: string
          customer_phone: string | null
          declined_at: string | null
          entry_mode: string | null
          global_margin_percent: number | null
          global_pitch_degrees: number | null
          hide_line_prices: boolean
          hide_totals: boolean
          id: string
          job_name: string | null
          job_status: string | null
          labor_margin_enabled: boolean | null
          labor_margin_percent: number | null
          material_margin_enabled: boolean | null
          material_margin_percent: number | null
          measurement_system: Database["public"]["Enums"]["measurement_system"]
          notes_internal: string | null
          original_summary_snapshot: Json | null
          quote_number: number | null
          show_margin_in_preview: boolean
          show_quantity_column: boolean
          site_address: string | null
          status: Database["public"]["Enums"]["quote_status"]
          takeoff_canvas_path: string | null
          takeoff_canvas_url: string | null
          takeoff_lines_path: string | null
          takeoff_lines_url: string | null
          tax_rate: number
          template_id: string | null
          trade: Database["public"]["Enums"]["trade"]
          updated_at: string
          viewed_at: string | null
          withdrawn_at: string | null
          withdrawn_by_user_id: string | null
        }
        Insert: {
          acceptance_token?: string | null
          acceptance_token_expires_at?: string | null
          accepted_at?: string | null
          company_id: string
          component_collection_id?: string | null
          cq_company_address?: string | null
          cq_company_email?: string | null
          cq_company_logo_url?: string | null
          cq_company_name?: string | null
          cq_company_phone?: string | null
          cq_footer_text?: string | null
          created_at?: string
          created_by_email?: string | null
          created_by_user_id?: string | null
          currency?: string | null
          customer_email?: string | null
          customer_name: string
          customer_phone?: string | null
          declined_at?: string | null
          entry_mode?: string | null
          global_margin_percent?: number | null
          global_pitch_degrees?: number | null
          hide_line_prices?: boolean
          hide_totals?: boolean
          id?: string
          job_name?: string | null
          job_status?: string | null
          labor_margin_enabled?: boolean | null
          labor_margin_percent?: number | null
          material_margin_enabled?: boolean | null
          material_margin_percent?: number | null
          measurement_system?: Database["public"]["Enums"]["measurement_system"]
          notes_internal?: string | null
          original_summary_snapshot?: Json | null
          quote_number?: number | null
          show_margin_in_preview?: boolean
          show_quantity_column?: boolean
          site_address?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          takeoff_canvas_path?: string | null
          takeoff_canvas_url?: string | null
          takeoff_lines_path?: string | null
          takeoff_lines_url?: string | null
          tax_rate?: number
          template_id?: string | null
          trade?: Database["public"]["Enums"]["trade"]
          updated_at?: string
          viewed_at?: string | null
          withdrawn_at?: string | null
          withdrawn_by_user_id?: string | null
        }
        Update: {
          acceptance_token?: string | null
          acceptance_token_expires_at?: string | null
          accepted_at?: string | null
          company_id?: string
          component_collection_id?: string | null
          cq_company_address?: string | null
          cq_company_email?: string | null
          cq_company_logo_url?: string | null
          cq_company_name?: string | null
          cq_company_phone?: string | null
          cq_footer_text?: string | null
          created_at?: string
          created_by_email?: string | null
          created_by_user_id?: string | null
          currency?: string | null
          customer_email?: string | null
          customer_name?: string
          customer_phone?: string | null
          declined_at?: string | null
          entry_mode?: string | null
          global_margin_percent?: number | null
          global_pitch_degrees?: number | null
          hide_line_prices?: boolean
          hide_totals?: boolean
          id?: string
          job_name?: string | null
          job_status?: string | null
          labor_margin_enabled?: boolean | null
          labor_margin_percent?: number | null
          material_margin_enabled?: boolean | null
          material_margin_percent?: number | null
          measurement_system?: Database["public"]["Enums"]["measurement_system"]
          notes_internal?: string | null
          original_summary_snapshot?: Json | null
          quote_number?: number | null
          show_margin_in_preview?: boolean
          show_quantity_column?: boolean
          site_address?: string | null
          status?: Database["public"]["Enums"]["quote_status"]
          takeoff_canvas_path?: string | null
          takeoff_canvas_url?: string | null
          takeoff_lines_path?: string | null
          takeoff_lines_url?: string | null
          tax_rate?: number
          template_id?: string | null
          trade?: Database["public"]["Enums"]["trade"]
          updated_at?: string
          viewed_at?: string | null
          withdrawn_at?: string | null
          withdrawn_by_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_quotes_component_collection_same_company"
            columns: ["company_id", "component_collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["company_id", "id"]
          },
          {
            foreignKeyName: "quotes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotes_withdrawn_by_user_id_fkey"
            columns: ["withdrawn_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          bucket_key: string
          count: number
          updated_at: string
          window_start: string
        }
        Insert: {
          bucket_key: string
          count?: number
          updated_at?: string
          window_start: string
        }
        Update: {
          bucket_key?: string
          count?: number
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      result_snapshots: {
        Row: {
          calculation_version: string
          collection_id: string | null
          contains_pii: boolean
          created_at: string
          id: string
          published_version: number | null
          result: Json
          supplier_id: string | null
          token: string
        }
        Insert: {
          calculation_version: string
          collection_id?: string | null
          contains_pii?: boolean
          created_at?: string
          id?: string
          published_version?: number | null
          result: Json
          supplier_id?: string | null
          token: string
        }
        Update: {
          calculation_version?: string
          collection_id?: string | null
          contains_pii?: boolean
          created_at?: string
          id?: string
          published_version?: number | null
          result?: Json
          supplier_id?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "result_snapshots_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "result_snapshots_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      roof_components: {
        Row: {
          component_kind: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          labour_rate: number
          labour_unit: string
          name: string
          pack_price: number | null
          pack_size: number | null
          pitch_type: string
          price_per_unit: number
          pricing_strategy: string
          sku: string | null
          sort_order: number
          suggested_waste_percent: number
          supplier_profile_id: string | null
          takeoff_slot: string | null
          tenant_id: string | null
          unit: string
          updated_at: string
        }
        Insert: {
          component_kind: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          labour_rate?: number
          labour_unit?: string
          name: string
          pack_price?: number | null
          pack_size?: number | null
          pitch_type?: string
          price_per_unit?: number
          pricing_strategy?: string
          sku?: string | null
          sort_order?: number
          suggested_waste_percent?: number
          supplier_profile_id?: string | null
          takeoff_slot?: string | null
          tenant_id?: string | null
          unit?: string
          updated_at?: string
        }
        Update: {
          component_kind?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          labour_rate?: number
          labour_unit?: string
          name?: string
          pack_price?: number | null
          pack_size?: number | null
          pitch_type?: string
          price_per_unit?: number
          pricing_strategy?: string
          sku?: string | null
          sort_order?: number
          suggested_waste_percent?: number
          supplier_profile_id?: string | null
          takeoff_slot?: string | null
          tenant_id?: string | null
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "roof_components_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_messages: {
        Row: {
          cancelled_reason: string | null
          claimed_at: string | null
          company_id: string
          created_at: string
          created_by_user_id: string
          failed_error: string | null
          fire_at: string
          fired_at: string | null
          id: string
          invoice_id: string | null
          order_id: string | null
          outbound_message_id: string | null
          pending_wait_days: number | null
          pending_wait_hours: number | null
          pending_wait_minutes: number | null
          quote_id: string | null
          recipient_email: string
          recipient_name: string | null
          require_no_response: boolean
          respect_quiet_hours: boolean
          status: string
          template_id: string | null
          trigger_anchor_at: string
          trigger_event: string
          updated_at: string
        }
        Insert: {
          cancelled_reason?: string | null
          claimed_at?: string | null
          company_id: string
          created_at?: string
          created_by_user_id: string
          failed_error?: string | null
          fire_at: string
          fired_at?: string | null
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          outbound_message_id?: string | null
          pending_wait_days?: number | null
          pending_wait_hours?: number | null
          pending_wait_minutes?: number | null
          quote_id?: string | null
          recipient_email: string
          recipient_name?: string | null
          require_no_response?: boolean
          respect_quiet_hours?: boolean
          status?: string
          template_id?: string | null
          trigger_anchor_at: string
          trigger_event: string
          updated_at?: string
        }
        Update: {
          cancelled_reason?: string | null
          claimed_at?: string | null
          company_id?: string
          created_at?: string
          created_by_user_id?: string
          failed_error?: string | null
          fire_at?: string
          fired_at?: string | null
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          outbound_message_id?: string | null
          pending_wait_days?: number | null
          pending_wait_hours?: number | null
          pending_wait_minutes?: number | null
          quote_id?: string | null
          recipient_email?: string
          recipient_name?: string | null
          require_no_response?: boolean
          respect_quiet_hours?: boolean
          status?: string
          template_id?: string | null
          trigger_anchor_at?: string
          trigger_event?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_created_by_user_id_fkey"
            columns: ["created_by_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "material_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_outbound_message_id_fkey"
            columns: ["outbound_message_id"]
            isOneToOne: false
            referencedRelation: "outbound_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_messages_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_assistant_conversations: {
        Row: {
          active_run_id: string | null
          company_id: string
          config_snapshot_at: string | null
          created_at: string
          id: string
          last_active_at: string
          title: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          active_run_id?: string | null
          company_id: string
          config_snapshot_at?: string | null
          created_at?: string
          id?: string
          last_active_at?: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          active_run_id?: string | null
          company_id?: string
          config_snapshot_at?: string | null
          created_at?: string
          id?: string
          last_active_at?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_assistant_conversations_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_assistant_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_assistant_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: string
          run_id: string | null
          sources: Json | null
          tool_calls: Json | null
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: string
          run_id?: string | null
          sources?: Json | null
          tool_calls?: Json | null
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: string
          run_id?: string | null
          sources?: Json | null
          tool_calls?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "smart_assistant_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "smart_assistant_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_assistant_runs: {
        Row: {
          client_request_id: string
          company_id: string
          conversation_id: string
          error_code: string | null
          finished_at: string | null
          id: string
          payload_hash: string
          started_at: string
          status: string
          tokens_in: number | null
          tokens_out: number | null
          user_id: string
        }
        Insert: {
          client_request_id: string
          company_id: string
          conversation_id: string
          error_code?: string | null
          finished_at?: string | null
          id?: string
          payload_hash: string
          started_at?: string
          status?: string
          tokens_in?: number | null
          tokens_out?: number | null
          user_id: string
        }
        Update: {
          client_request_id?: string
          company_id?: string
          conversation_id?: string
          error_code?: string | null
          finished_at?: string | null
          id?: string
          payload_hash?: string
          started_at?: string
          status?: string
          tokens_in?: number | null
          tokens_out?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_assistant_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_assistant_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "smart_assistant_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_assistant_runs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_events: {
        Row: {
          actor_user_id: string | null
          company_id: string | null
          created_at: string
          event_type: string
          from_plan_code: string | null
          from_status: string | null
          id: string
          notes: string | null
          stripe_event_created: string | null
          stripe_event_id: string | null
          stripe_event_type: string | null
          stripe_payload: Json | null
          to_plan_code: string | null
          to_status: string | null
        }
        Insert: {
          actor_user_id?: string | null
          company_id?: string | null
          created_at?: string
          event_type: string
          from_plan_code?: string | null
          from_status?: string | null
          id?: string
          notes?: string | null
          stripe_event_created?: string | null
          stripe_event_id?: string | null
          stripe_event_type?: string | null
          stripe_payload?: Json | null
          to_plan_code?: string | null
          to_status?: string | null
        }
        Update: {
          actor_user_id?: string | null
          company_id?: string | null
          created_at?: string
          event_type?: string
          from_plan_code?: string | null
          from_status?: string | null
          id?: string
          notes?: string | null
          stripe_event_created?: string | null
          stripe_event_id?: string | null
          stripe_event_type?: string | null
          stripe_payload?: Json | null
          to_plan_code?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plans: {
        Row: {
          active: boolean
          ai_assist_points_limit: number | null
          attachment_limit: number | null
          catalog_limit: number | null
          code: string
          coming_soon: boolean
          component_limit: number | null
          created_at: string
          display_name: string
          feat_activity_card: boolean
          feat_attachment_library: boolean
          feat_catalogs: boolean
          feat_digital_takeoff: boolean
          feat_email_send: boolean
          feat_flashings: boolean
          feat_followups: boolean
          feat_invoices: boolean
          feat_material_orders: boolean
          feat_message_center: boolean
          feature_blurbs: string[]
          flashing_limit: number | null
          included_seats: number
          monthly_ai_parse_limit: number | null
          monthly_ai_tokens: number | null
          monthly_invoice_limit: number | null
          monthly_material_order_limit: number | null
          monthly_quote_limit: number
          price_cents_monthly: number
          price_cents_monthly_original: number | null
          sort_order: number
          storage_limit_bytes: number
          stripe_launch_coupon_id: string | null
          stripe_price_id_live: string | null
          stripe_price_id_test: string | null
          tagline: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          ai_assist_points_limit?: number | null
          attachment_limit?: number | null
          catalog_limit?: number | null
          code: string
          coming_soon?: boolean
          component_limit?: number | null
          created_at?: string
          display_name: string
          feat_activity_card?: boolean
          feat_attachment_library?: boolean
          feat_catalogs?: boolean
          feat_digital_takeoff?: boolean
          feat_email_send?: boolean
          feat_flashings?: boolean
          feat_followups?: boolean
          feat_invoices?: boolean
          feat_material_orders?: boolean
          feat_message_center?: boolean
          feature_blurbs?: string[]
          flashing_limit?: number | null
          included_seats?: number
          monthly_ai_parse_limit?: number | null
          monthly_ai_tokens?: number | null
          monthly_invoice_limit?: number | null
          monthly_material_order_limit?: number | null
          monthly_quote_limit: number
          price_cents_monthly: number
          price_cents_monthly_original?: number | null
          sort_order: number
          storage_limit_bytes: number
          stripe_launch_coupon_id?: string | null
          stripe_price_id_live?: string | null
          stripe_price_id_test?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          ai_assist_points_limit?: number | null
          attachment_limit?: number | null
          catalog_limit?: number | null
          code?: string
          coming_soon?: boolean
          component_limit?: number | null
          created_at?: string
          display_name?: string
          feat_activity_card?: boolean
          feat_attachment_library?: boolean
          feat_catalogs?: boolean
          feat_digital_takeoff?: boolean
          feat_email_send?: boolean
          feat_flashings?: boolean
          feat_followups?: boolean
          feat_invoices?: boolean
          feat_material_orders?: boolean
          feat_message_center?: boolean
          feature_blurbs?: string[]
          flashing_limit?: number | null
          included_seats?: number
          monthly_ai_parse_limit?: number | null
          monthly_ai_tokens?: number | null
          monthly_invoice_limit?: number | null
          monthly_material_order_limit?: number | null
          monthly_quote_limit?: number
          price_cents_monthly?: number
          price_cents_monthly_original?: number | null
          sort_order?: number
          storage_limit_bytes?: number
          stripe_launch_coupon_id?: string | null
          stripe_price_id_live?: string | null
          stripe_price_id_test?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      supplier_applications: {
        Row: {
          account_email: string
          business_name: string
          contact_email: string
          contact_person: string
          created_at: string
          has_account: boolean
          id: number
          location: string
          message: string | null
          status: string
          updated_at: string
          website: string | null
        }
        Insert: {
          account_email: string
          business_name: string
          contact_email: string
          contact_person: string
          created_at?: string
          has_account?: boolean
          id?: never
          location: string
          message?: string | null
          status?: string
          updated_at?: string
          website?: string | null
        }
        Update: {
          account_email?: string
          business_name?: string
          contact_email?: string
          contact_person?: string
          created_at?: string
          has_account?: boolean
          id?: never
          location?: string
          message?: string | null
          status?: string
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      supplier_change_notifications: {
        Row: {
          change_type: string
          component_id: string | null
          created_at: string
          id: string
          new_snapshot: Json | null
          old_snapshot: Json | null
          supplier_library_id: string
          version_from: number
          version_to: number
        }
        Insert: {
          change_type: string
          component_id?: string | null
          created_at?: string
          id?: string
          new_snapshot?: Json | null
          old_snapshot?: Json | null
          supplier_library_id: string
          version_from?: number
          version_to?: number
        }
        Update: {
          change_type?: string
          component_id?: string | null
          created_at?: string
          id?: string
          new_snapshot?: Json | null
          old_snapshot?: Json | null
          supplier_library_id?: string
          version_from?: number
          version_to?: number
        }
        Relationships: [
          {
            foreignKeyName: "supplier_change_notifications_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_change_notifications_supplier_library_id_fkey"
            columns: ["supplier_library_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_library_publications: {
        Row: {
          components_snapshot: Json
          id: string
          published_at: string
          published_by: string | null
          supplier_library_id: string
          version: number
        }
        Insert: {
          components_snapshot?: Json
          id?: string
          published_at?: string
          published_by?: string | null
          supplier_library_id: string
          version: number
        }
        Update: {
          components_snapshot?: Json
          id?: string
          published_at?: string
          published_by?: string | null
          supplier_library_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "supplier_library_publications_supplier_library_id_fkey"
            columns: ["supplier_library_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_library_subscriptions: {
        Row: {
          alerts_enabled: boolean
          company_id: string
          created_at: string
          field_preferences: Json | null
          id: string
          source_library_id: string
          updated_at: string
        }
        Insert: {
          alerts_enabled?: boolean
          company_id: string
          created_at?: string
          field_preferences?: Json | null
          id?: string
          source_library_id: string
          updated_at?: string
        }
        Update: {
          alerts_enabled?: boolean
          company_id?: string
          created_at?: string
          field_preferences?: Json | null
          id?: string
          source_library_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_library_subscriptions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_library_subscriptions_source_library_id_fkey"
            columns: ["source_library_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_profiles: {
        Row: {
          address_visibility: string
          allow_custom_pricing: boolean
          approved_at: string | null
          approved_by: string | null
          banner_url: string | null
          branch_city: string | null
          branch_country: string | null
          branch_latitude: number | null
          branch_longitude: number | null
          branch_postcode: string | null
          branch_region: string | null
          brand_accent_color: string | null
          brand_primary_color: string | null
          brands: string[] | null
          business_registration_number: string | null
          company_id: string | null
          contact_email: string | null
          country: string | null
          created_at: string
          currency: string
          default_takeoff_collection_id: string | null
          default_trade: string
          delivery_assumptions: string | null
          delivery_coverage: string[] | null
          delivery_requires_confirmation: boolean | null
          description: string | null
          enquiries_enabled: boolean
          enquiry_cc_emails: string[] | null
          enquiry_email: string | null
          excluded_delivery_regions: string[] | null
          exclusions: string | null
          freight_available: boolean | null
          id: string
          instant_pricing_available: boolean
          keywords: string[] | null
          local_service_areas: string[] | null
          logo_url: string | null
          master_email: string | null
          national_coverage: boolean | null
          opening_hours: Json | null
          out_of_area_pricing_allowed: boolean | null
          phone_number: string | null
          pickup_available: boolean | null
          price_list_content_type: string | null
          price_list_filename: string | null
          price_list_includes_tax: boolean | null
          price_list_uploaded_at: string | null
          price_list_url: string | null
          price_range: string | null
          price_type: string
          price_valid_until: string | null
          pricing_excludes_freight: boolean | null
          pricing_updated_at: string | null
          product_categories: string[] | null
          public_catalogue_enabled: boolean
          public_contact_visibility: string
          public_page_enabled: boolean
          public_price_visibility: string
          publication_state: string
          publication_updated_at: string | null
          publication_updated_by: string | null
          regional_coverage: string[] | null
          roofing_types: string[] | null
          search_indexing_enabled: boolean
          service_areas: string[] | null
          slug: string
          status: string
          supplier_name: string
          takeoff_builder_enabled: boolean
          takeoff_library_includes_tax: boolean | null
          tax_name: string | null
          tax_rate: number | null
          tax_treatment: string
          updated_at: string
          verification_link: string | null
          website_url: string | null
        }
        Insert: {
          address_visibility?: string
          allow_custom_pricing?: boolean
          approved_at?: string | null
          approved_by?: string | null
          banner_url?: string | null
          branch_city?: string | null
          branch_country?: string | null
          branch_latitude?: number | null
          branch_longitude?: number | null
          branch_postcode?: string | null
          branch_region?: string | null
          brand_accent_color?: string | null
          brand_primary_color?: string | null
          brands?: string[] | null
          business_registration_number?: string | null
          company_id?: string | null
          contact_email?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          default_takeoff_collection_id?: string | null
          default_trade?: string
          delivery_assumptions?: string | null
          delivery_coverage?: string[] | null
          delivery_requires_confirmation?: boolean | null
          description?: string | null
          enquiries_enabled?: boolean
          enquiry_cc_emails?: string[] | null
          enquiry_email?: string | null
          excluded_delivery_regions?: string[] | null
          exclusions?: string | null
          freight_available?: boolean | null
          id?: string
          instant_pricing_available?: boolean
          keywords?: string[] | null
          local_service_areas?: string[] | null
          logo_url?: string | null
          master_email?: string | null
          national_coverage?: boolean | null
          opening_hours?: Json | null
          out_of_area_pricing_allowed?: boolean | null
          phone_number?: string | null
          pickup_available?: boolean | null
          price_list_content_type?: string | null
          price_list_filename?: string | null
          price_list_includes_tax?: boolean | null
          price_list_uploaded_at?: string | null
          price_list_url?: string | null
          price_range?: string | null
          price_type?: string
          price_valid_until?: string | null
          pricing_excludes_freight?: boolean | null
          pricing_updated_at?: string | null
          product_categories?: string[] | null
          public_catalogue_enabled?: boolean
          public_contact_visibility?: string
          public_page_enabled?: boolean
          public_price_visibility?: string
          publication_state?: string
          publication_updated_at?: string | null
          publication_updated_by?: string | null
          regional_coverage?: string[] | null
          roofing_types?: string[] | null
          search_indexing_enabled?: boolean
          service_areas?: string[] | null
          slug: string
          status?: string
          supplier_name: string
          takeoff_builder_enabled?: boolean
          takeoff_library_includes_tax?: boolean | null
          tax_name?: string | null
          tax_rate?: number | null
          tax_treatment?: string
          updated_at?: string
          verification_link?: string | null
          website_url?: string | null
        }
        Update: {
          address_visibility?: string
          allow_custom_pricing?: boolean
          approved_at?: string | null
          approved_by?: string | null
          banner_url?: string | null
          branch_city?: string | null
          branch_country?: string | null
          branch_latitude?: number | null
          branch_longitude?: number | null
          branch_postcode?: string | null
          branch_region?: string | null
          brand_accent_color?: string | null
          brand_primary_color?: string | null
          brands?: string[] | null
          business_registration_number?: string | null
          company_id?: string | null
          contact_email?: string | null
          country?: string | null
          created_at?: string
          currency?: string
          default_takeoff_collection_id?: string | null
          default_trade?: string
          delivery_assumptions?: string | null
          delivery_coverage?: string[] | null
          delivery_requires_confirmation?: boolean | null
          description?: string | null
          enquiries_enabled?: boolean
          enquiry_cc_emails?: string[] | null
          enquiry_email?: string | null
          excluded_delivery_regions?: string[] | null
          exclusions?: string | null
          freight_available?: boolean | null
          id?: string
          instant_pricing_available?: boolean
          keywords?: string[] | null
          local_service_areas?: string[] | null
          logo_url?: string | null
          master_email?: string | null
          national_coverage?: boolean | null
          opening_hours?: Json | null
          out_of_area_pricing_allowed?: boolean | null
          phone_number?: string | null
          pickup_available?: boolean | null
          price_list_content_type?: string | null
          price_list_filename?: string | null
          price_list_includes_tax?: boolean | null
          price_list_uploaded_at?: string | null
          price_list_url?: string | null
          price_range?: string | null
          price_type?: string
          price_valid_until?: string | null
          pricing_excludes_freight?: boolean | null
          pricing_updated_at?: string | null
          product_categories?: string[] | null
          public_catalogue_enabled?: boolean
          public_contact_visibility?: string
          public_page_enabled?: boolean
          public_price_visibility?: string
          publication_state?: string
          publication_updated_at?: string | null
          publication_updated_by?: string | null
          regional_coverage?: string[] | null
          roofing_types?: string[] | null
          search_indexing_enabled?: boolean
          service_areas?: string[] | null
          slug?: string
          status?: string
          supplier_name?: string
          takeoff_builder_enabled?: boolean
          takeoff_library_includes_tax?: boolean | null
          tax_name?: string | null
          tax_rate?: number | null
          tax_treatment?: string
          updated_at?: string
          verification_link?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_profiles_default_takeoff_collection_fk"
            columns: ["default_takeoff_collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_takeoff_enquiries: {
        Row: {
          attribution: Json | null
          canonical_url: string | null
          collection_id: string | null
          consent_version: string
          created_at: string
          currency: string | null
          delivery_status: string
          id: string
          include_files: boolean
          include_pricing: boolean
          include_quantities: boolean
          include_result_link: boolean
          intent: string
          marketing_consent: boolean
          message: string
          next_retry_at: string | null
          provider_error: string | null
          provider_id: string | null
          published_version: number | null
          result_snapshot: Json | null
          result_token: string | null
          retry_count: number
          sender_email: string
          sender_name: string
          sender_phone: string | null
          sent_at: string | null
          supplier_profile_id: string
          totals: Json | null
          updated_at: string
        }
        Insert: {
          attribution?: Json | null
          canonical_url?: string | null
          collection_id?: string | null
          consent_version?: string
          created_at?: string
          currency?: string | null
          delivery_status?: string
          id?: string
          include_files?: boolean
          include_pricing?: boolean
          include_quantities?: boolean
          include_result_link?: boolean
          intent?: string
          marketing_consent?: boolean
          message?: string
          next_retry_at?: string | null
          provider_error?: string | null
          provider_id?: string | null
          published_version?: number | null
          result_snapshot?: Json | null
          result_token?: string | null
          retry_count?: number
          sender_email: string
          sender_name: string
          sender_phone?: string | null
          sent_at?: string | null
          supplier_profile_id: string
          totals?: Json | null
          updated_at?: string
        }
        Update: {
          attribution?: Json | null
          canonical_url?: string | null
          collection_id?: string | null
          consent_version?: string
          created_at?: string
          currency?: string | null
          delivery_status?: string
          id?: string
          include_files?: boolean
          include_pricing?: boolean
          include_quantities?: boolean
          include_result_link?: boolean
          intent?: string
          marketing_consent?: boolean
          message?: string
          next_retry_at?: string | null
          provider_error?: string | null
          provider_id?: string | null
          published_version?: number | null
          result_snapshot?: Json | null
          result_token?: string | null
          retry_count?: number
          sender_email?: string
          sender_name?: string
          sender_phone?: string | null
          sent_at?: string | null
          supplier_profile_id?: string
          totals?: Json | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_takeoff_enquiries_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_takeoff_enquiries_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_takeoff_enquiry_attempts: {
        Row: {
          attempt_number: number
          attempted_at: string
          enquiry_id: string
          error: string | null
          id: string
          provider_id: string | null
          status: string
        }
        Insert: {
          attempt_number: number
          attempted_at?: string
          enquiry_id: string
          error?: string | null
          id?: string
          provider_id?: string | null
          status: string
        }
        Update: {
          attempt_number?: number
          attempted_at?: string
          enquiry_id?: string
          error?: string | null
          id?: string
          provider_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_takeoff_enquiry_attempts_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "supplier_takeoff_enquiries"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_takeoff_enquiry_files: {
        Row: {
          content_type: string
          created_at: string
          enquiry_id: string | null
          expires_at: string
          filename: string
          id: string
          size_bytes: number
          storage_path: string
        }
        Insert: {
          content_type: string
          created_at?: string
          enquiry_id?: string | null
          expires_at?: string
          filename: string
          id?: string
          size_bytes: number
          storage_path: string
        }
        Update: {
          content_type?: string
          created_at?: string
          enquiry_id?: string | null
          expires_at?: string
          filename?: string
          id?: string
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_takeoff_enquiry_files_enquiry_id_fkey"
            columns: ["enquiry_id"]
            isOneToOne: false
            referencedRelation: "supplier_takeoff_enquiries"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_takeoff_library_snapshots: {
        Row: {
          collection_id: string
          components_json: Json
          created_at: string
          currency: string
          id: string
          published_version: number
          supplier_profile_id: string
        }
        Insert: {
          collection_id: string
          components_json: Json
          created_at?: string
          currency: string
          id?: string
          published_version: number
          supplier_profile_id: string
        }
        Update: {
          collection_id?: string
          components_json?: Json
          created_at?: string
          currency?: string
          id?: string
          published_version?: number
          supplier_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_takeoff_library_snapshots_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "component_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_takeoff_library_snapshots_supplier_profile_id_fkey"
            columns: ["supplier_profile_id"]
            isOneToOne: false
            referencedRelation: "supplier_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_tool_outputs: {
        Row: {
          created_at: string
          currency: string | null
          id: string
          item_count: number | null
          payload: Json | null
          pdf_path: string | null
          tool_slug: string
          total_labour: number | null
          total_material: number | null
          trade: string | null
        }
        Insert: {
          created_at?: string
          currency?: string | null
          id?: string
          item_count?: number | null
          payload?: Json | null
          pdf_path?: string | null
          tool_slug: string
          total_labour?: number | null
          total_material?: number | null
          trade?: string | null
        }
        Update: {
          created_at?: string
          currency?: string | null
          id?: string
          item_count?: number | null
          payload?: Json | null
          pdf_path?: string | null
          tool_slug?: string
          total_labour?: number | null
          total_material?: number | null
          trade?: string | null
        }
        Relationships: []
      }
      supplier_update_resolutions: {
        Row: {
          applied_fields: string[] | null
          company_id: string
          id: string
          imported_component_id: string | null
          notification_id: string
          resolved_at: string
          resolved_by: string | null
          status: string
        }
        Insert: {
          applied_fields?: string[] | null
          company_id: string
          id?: string
          imported_component_id?: string | null
          notification_id: string
          resolved_at?: string
          resolved_by?: string | null
          status: string
        }
        Update: {
          applied_fields?: string[] | null
          company_id?: string
          id?: string
          imported_component_id?: string | null
          notification_id?: string
          resolved_at?: string
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_update_resolutions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_update_resolutions_imported_component_id_fkey"
            columns: ["imported_component_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_update_resolutions_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "supplier_change_notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          app_version: string | null
          assignee_user_id: string | null
          auto_close_at: string | null
          body: string
          category: string
          company_id: string
          created_at: string
          created_by_system: boolean
          email_forward_error: string | null
          email_forwarded_at: string | null
          id: string
          messages: Json
          page_context: string | null
          priority: string
          related_stripe_charge_id: string | null
          related_stripe_dispute_id: string | null
          resolved_at: string | null
          status: string
          subject: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          app_version?: string | null
          assignee_user_id?: string | null
          auto_close_at?: string | null
          body: string
          category?: string
          company_id: string
          created_at?: string
          created_by_system?: boolean
          email_forward_error?: string | null
          email_forwarded_at?: string | null
          id?: string
          messages?: Json
          page_context?: string | null
          priority?: string
          related_stripe_charge_id?: string | null
          related_stripe_dispute_id?: string | null
          resolved_at?: string | null
          status?: string
          subject: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          app_version?: string | null
          assignee_user_id?: string | null
          auto_close_at?: string | null
          body?: string
          category?: string
          company_id?: string
          created_at?: string
          created_by_system?: boolean
          email_forward_error?: string | null
          email_forwarded_at?: string | null
          id?: string
          messages?: Json
          page_context?: string | null
          priority?: string
          related_stripe_charge_id?: string | null
          related_stripe_dispute_id?: string | null
          resolved_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      takeoff_diagnostics: {
        Row: {
          company_id: string
          created_at: string
          id: string
          payload: Json
          user_agent: string
          user_id: string | null
        }
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          payload: Json
          user_agent?: string
          user_id?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          payload?: Json
          user_agent?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "takeoff_diagnostics_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "takeoff_diagnostics_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      },
      takeoff_pages: {
        Row: {
          ai_scan_result: Json | null
          calibration_metadata: Json | null
          canvas_image_path: string | null
          created_at: string
          id: string
          image_revision: string | null
          image_storage_path: string | null
          lines_image_path: string | null
          page_name: string | null
          page_order: number
          pan_zoom_state: Json | null
          quote_id: string
          quote_roof_area_id: string | null
          scale_calibration: Json | null
          session_id: string
        }
        Insert: {
          ai_scan_result?: Json | null
          calibration_metadata?: Json | null
          canvas_image_path?: string | null
          created_at?: string
          id?: string
          image_revision?: string | null
          image_storage_path?: string | null
          lines_image_path?: string | null
          page_name?: string | null
          page_order?: number
          pan_zoom_state?: Json | null
          quote_id: string
          quote_roof_area_id?: string | null
          scale_calibration?: Json | null
          session_id: string
        }
        Update: {
          ai_scan_result?: Json | null
          calibration_metadata?: Json | null
          canvas_image_path?: string | null
          created_at?: string
          id?: string
          image_revision?: string | null
          image_storage_path?: string | null
          lines_image_path?: string | null
          page_name?: string | null
          page_order?: number
          pan_zoom_state?: Json | null
          quote_id?: string
          quote_roof_area_id?: string | null
          scale_calibration?: Json | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_takeoff_pages_session_quote"
            columns: ["session_id", "quote_id"]
            isOneToOne: false
            referencedRelation: "takeoff_sessions"
            referencedColumns: ["id", "quote_id"]
          },
          {
            foreignKeyName: "takeoff_pages_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "takeoff_pages_quote_roof_area_id_fkey"
            columns: ["quote_roof_area_id"]
            isOneToOne: false
            referencedRelation: "quote_roof_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      takeoff_sessions: {
        Row: {
          created_at: string
          id: string
          quote_id: string
          version: number
        }
        Insert: {
          created_at?: string
          id?: string
          quote_id: string
          version?: number
        }
        Update: {
          created_at?: string
          id?: string
          quote_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "takeoff_sessions_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: true
            referencedRelation: "quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      template_components: {
        Row: {
          component_library_id: string
          component_type: Database["public"]["Enums"]["component_type"]
          created_at: string
          id: string
          is_included_by_default: boolean
          override_labour_rate: number | null
          override_material_rate: number | null
          override_pitch_type: Database["public"]["Enums"]["pitch_type"] | null
          override_waste_fixed: number | null
          override_waste_percent: number | null
          override_waste_type: Database["public"]["Enums"]["waste_type"] | null
          sort_order: number
          template_id: string
          template_roof_area_id: string | null
        }
        Insert: {
          component_library_id: string
          component_type?: Database["public"]["Enums"]["component_type"]
          created_at?: string
          id?: string
          is_included_by_default?: boolean
          override_labour_rate?: number | null
          override_material_rate?: number | null
          override_pitch_type?: Database["public"]["Enums"]["pitch_type"] | null
          override_waste_fixed?: number | null
          override_waste_percent?: number | null
          override_waste_type?: Database["public"]["Enums"]["waste_type"] | null
          sort_order?: number
          template_id: string
          template_roof_area_id?: string | null
        }
        Update: {
          component_library_id?: string
          component_type?: Database["public"]["Enums"]["component_type"]
          created_at?: string
          id?: string
          is_included_by_default?: boolean
          override_labour_rate?: number | null
          override_material_rate?: number | null
          override_pitch_type?: Database["public"]["Enums"]["pitch_type"] | null
          override_waste_fixed?: number | null
          override_waste_percent?: number | null
          override_waste_type?: Database["public"]["Enums"]["waste_type"] | null
          sort_order?: number
          template_id?: string
          template_roof_area_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "template_components_component_library_id_fkey"
            columns: ["component_library_id"]
            isOneToOne: false
            referencedRelation: "component_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "template_components_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "template_components_template_roof_area_id_fkey"
            columns: ["template_roof_area_id"]
            isOneToOne: false
            referencedRelation: "template_roof_areas"
            referencedColumns: ["id"]
          },
        ]
      }
      template_roof_areas: {
        Row: {
          created_at: string
          default_input_mode: Database["public"]["Enums"]["input_mode"]
          id: string
          label: string
          sort_order: number
          template_id: string
        }
        Insert: {
          created_at?: string
          default_input_mode?: Database["public"]["Enums"]["input_mode"]
          id?: string
          label: string
          sort_order?: number
          template_id: string
        }
        Update: {
          created_at?: string
          default_input_mode?: Database["public"]["Enums"]["input_mode"]
          id?: string
          label?: string
          sort_order?: number
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "template_roof_areas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      templates: {
        Row: {
          company_id: string
          created_at: string
          customer_template_id: string | null
          description: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          roofing_profile: string | null
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          customer_template_id?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          roofing_profile?: string | null
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          customer_template_id?: string | null
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          roofing_profile?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "templates_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "templates_customer_template_id_fkey"
            columns: ["customer_template_id"]
            isOneToOne: false
            referencedRelation: "customer_quote_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          copy: Json
          created_at: string
          currency: string
          currency_symbol: string
          default_units: string
          domains: string[]
          favicon_url: string | null
          id: string
          logo_url: string | null
          name: string
          slug: string
          status: string
          theme: Json
          updated_at: string
        }
        Insert: {
          copy?: Json
          created_at?: string
          currency?: string
          currency_symbol?: string
          default_units?: string
          domains?: string[]
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          name: string
          slug: string
          status?: string
          theme?: Json
          updated_at?: string
        }
        Update: {
          copy?: Json
          created_at?: string
          currency?: string
          currency_symbol?: string
          default_units?: string
          domains?: string[]
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          slug?: string
          status?: string
          theme?: Json
          updated_at?: string
        }
        Relationships: []
      }
      user_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_security_questions: {
        Row: {
          answer_hash: string
          created_at: string
          id: string
          question: string
          slot: number
          updated_at: string
          user_id: string
        }
        Insert: {
          answer_hash: string
          created_at?: string
          id?: string
          question: string
          slot: number
          updated_at?: string
          user_id: string
        }
        Update: {
          answer_hash?: string
          created_at?: string
          id?: string
          question?: string
          slot?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_security_questions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          assistant_enabled: boolean
          company_id: string
          created_at: string
          email: string
          email_notifications_enabled: boolean
          full_name: string | null
          id: string
          is_admin: boolean
          last_email_change_at: string | null
          mfa_required: boolean
          role: string
          send_test_tip_seen_at: string | null
          tutorials_seen_at: string | null
          v2_welcome_seen_at: string | null
          updated_at: string
        }
        Insert: {
          assistant_enabled?: boolean
          company_id: string
          created_at?: string
          email: string
          email_notifications_enabled?: boolean
          full_name?: string | null
          id: string
          is_admin?: boolean
          last_email_change_at?: string | null
          mfa_required?: boolean
          role?: string
          send_test_tip_seen_at?: string | null
          tutorials_seen_at?: string | null
          v2_welcome_seen_at?: string | null
          updated_at?: string
        }
        Update: {
          assistant_enabled?: boolean
          company_id?: string
          created_at?: string
          email?: string
          email_notifications_enabled?: boolean
          full_name?: string | null
          id?: string
          is_admin?: boolean
          last_email_change_at?: string | null
          mfa_required?: boolean
          role?: string
          send_test_tip_seen_at?: string | null
          tutorials_seen_at?: string | null
          v2_welcome_seen_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "users_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          event_id: string
          event_type: string
          id: string
          payload: Json
          processed_at: string | null
          processing_result: string | null
          provider: string
          received_at: string
          signature_verified: boolean
        }
        Insert: {
          event_id: string
          event_type: string
          id?: string
          payload: Json
          processed_at?: string | null
          processing_result?: string | null
          provider: string
          received_at?: string
          signature_verified: boolean
        }
        Update: {
          event_id?: string
          event_type?: string
          id?: string
          payload?: Json
          processed_at?: string | null
          processing_result?: string | null
          provider?: string
          received_at?: string
          signature_verified?: boolean
        }
        Relationships: []
      }
      xero_connections: {
        Row: {
          access_expires_at: string
          access_token: string
          company_id: string
          created_at: string
          id: string
          refresh_token: string
          scopes: string | null
          tenant_id: string
          tenant_name: string
          tenant_type: string | null
          token_type: string
          updated_at: string
        }
        Insert: {
          access_expires_at: string
          access_token: string
          company_id: string
          created_at?: string
          id?: string
          refresh_token: string
          scopes?: string | null
          tenant_id: string
          tenant_name: string
          tenant_type?: string | null
          token_type?: string
          updated_at?: string
        }
        Update: {
          access_expires_at?: string
          access_token?: string
          company_id?: string
          created_at?: string
          id?: string
          refresh_token?: string
          scopes?: string | null
          tenant_id?: string
          tenant_name?: string
          tenant_type?: string | null
          token_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_connections_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      subscription_events_audit_v1: {
        Row: {
          actor_user_id: string | null
          company_id: string | null
          created_at: string | null
          event_type: string | null
          from_plan_code: string | null
          from_status: string | null
          id: string | null
          notes: string | null
          to_plan_code: string | null
          to_status: string | null
        }
        Insert: {
          actor_user_id?: string | null
          company_id?: string | null
          created_at?: string | null
          event_type?: string | null
          from_plan_code?: string | null
          from_status?: string | null
          id?: string | null
          notes?: string | null
          to_plan_code?: string | null
          to_status?: string | null
        }
        Update: {
          actor_user_id?: string | null
          company_id?: string | null
          created_at?: string | null
          event_type?: string | null
          from_plan_code?: string | null
          from_status?: string | null
          id?: string | null
          notes?: string | null
          to_plan_code?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      qcp_begin_voice_call: {
        Args: {
          p_account_id: string
          p_audio_bytes: number
          p_company_id: string
          p_mode: string
          p_payload_hash: string
          p_request_key: string
          p_reserved_micro_usd: number
          p_user_id: string
        }
        Returns: Json
      }
      qcp_finish_voice_call: {
        Args: {
          p_actual_micro_usd?: number
          p_call_id: string
          p_company_id: string
        }
        Returns: Json
      }
      adjust_company_storage: {
        Args: { p_company_id: string; p_delta_bytes: number }
        Returns: undefined
      }
      auth_user_has_password: { Args: { uid: string }; Returns: boolean }
      calibration_ai_enabled: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      cancel_ai_scan_job: {
        Args: { p_company_id: string; p_job_id: string }
        Returns: {
          points_refunded: boolean
          points_remaining: number
          status: string
          success: boolean
        }[]
      }
      check_and_deduct_ai_points: {
        Args: { p_company_id: string; p_points_to_spend: number }
        Returns: {
          allowed: boolean
          error: string
          point_limit: number
          remaining: number
        }[]
      }
      check_storage_quota: {
        Args: { p_company_id: string; p_file_size: number }
        Returns: boolean
      }
      claim_ai_scan_job: {
        Args: { p_max_active_jobs?: number; p_max_per_company?: number }
        Returns: {
          attempt_count: number
          canvas_height: number
          canvas_width: number
          company_id: string
          created_at: string
          current_stage: string
          id: string
          image_data: string
          intermediate_result: Json
          page_id: string
          points_cost: number
          quality: string
          quote_id: string
          user_id: string
        }[]
      }
      claim_due_scheduled_messages: {
        Args: { p_limit?: number; p_stale_minutes?: number }
        Returns: {
          cancelled_reason: string | null
          claimed_at: string | null
          company_id: string
          created_at: string
          created_by_user_id: string
          failed_error: string | null
          fire_at: string
          fired_at: string | null
          id: string
          invoice_id: string | null
          order_id: string | null
          outbound_message_id: string | null
          pending_wait_days: number | null
          pending_wait_hours: number | null
          pending_wait_minutes: number | null
          quote_id: string | null
          recipient_email: string
          recipient_name: string | null
          require_no_response: boolean
          respect_quiet_hours: boolean
          status: string
          template_id: string | null
          trigger_anchor_at: string
          trigger_event: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "scheduled_messages"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      company_attachment_count: {
        Args: { p_company_id: string }
        Returns: number
      }
      company_catalog_count: { Args: { p_company_id: string }; Returns: number }
      company_component_count: {
        Args: { p_company_id: string }
        Returns: number
      }
      company_effective_plan_active: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      company_effective_plan_code: {
        Args: { p_company_id: string }
        Returns: string
      }
      company_flashing_count: {
        Args: { p_company_id: string }
        Returns: number
      }
      company_has_feature: {
        Args: { p_company_id: string; p_feature: string }
        Returns: boolean
      }
      company_invoice_count: { Args: { p_company_id: string }; Returns: number }
      company_order_count: { Args: { p_company_id: string }; Returns: number }
      complete_ai_scan_job: {
        Args: { p_job_id: string; p_result: Json }
        Returns: boolean
      }
      compute_idempotency_key: {
        Args: {
          p_company_id: string
          p_operation?: string
          p_provider: string
          p_source_id: string
          p_source_revision: number
          p_source_type: string
        }
        Returns: string
      }
      consume_rate_limit: {
        Args: { p_key: string; p_max: number; p_window_ms: number }
        Returns: boolean
      }
      create_invoice_atomic: {
        Args: { p_company_id: string; p_payload: Json; p_user_id: string }
        Returns: string
      }
      create_quote_atomic: {
        Args: { p_company_id: string; p_payload: Json; p_user_id: string }
        Returns: string
      }
      current_company_id: { Args: never; Returns: string }
      current_user_id: { Args: never; Returns: string }
      decrypt_credential: {
        Args: { p_ciphertext: string; p_key: string }
        Returns: string
      }
      encrypt_credential: {
        Args: { p_key: string; p_plaintext: string }
        Returns: string
      }
      ensure_ai_system_components: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      ensure_company_has_collection: {
        Args: { p_company_id: string }
        Returns: string
      }
      fail_ai_scan_job: {
        Args: {
          p_failure_code: string
          p_failure_message: string
          p_job_id: string
          p_should_refund?: boolean
        }
        Returns: boolean
      }
      generate_invoice_number: {
        Args: { p_company_id: string }
        Returns: string
      }
      get_ai_assist_points_status: {
        Args: { p_company_id: string }
        Returns: {
          is_blocked: boolean
          point_limit: number
          remaining: number
          used: number
        }[]
      }
      get_integration_credential: {
        Args: {
          p_credential_type: string
          p_encryption_key: string
          p_integration_id: string
        }
        Returns: string
      }
      get_next_quote_number: { Args: { p_company_id: string }; Returns: number }
      import_catalog_rows_atomic: {
        Args: {
          p_catalog_id: string
          p_company_id: string
          p_is_first: boolean
          p_is_last: boolean
          p_rows: Json
        }
        Returns: {
          data_bytes: number
          over_quota: boolean
          row_count: number
        }[]
      }
      increment_assistant_token_usage: {
        Args: {
          p_company_id: string
          p_month_key: string
          p_tokens: number
          p_usage_date: string
          p_user_id: string
        }
        Returns: undefined
      }
      is_measurement_type_allowed_for_trade: {
        Args: { p_mtype: string; p_trade: string }
        Returns: boolean
      }
      match_doc_chunks: {
        Args: {
          filter_section?: string
          match_count?: number
          query_embedding: string
        }
        Returns: {
          chunk_index: number
          content: string
          heading: string
          section: string
          similarity: number
          slug: string
        }[]
      }
      match_sa_chunks: {
        Args: {
          p_company?: string
          p_match_count?: number
          p_query_embedding: string
        }
        Returns: {
          chunk_id: string
          company_id: string
          content: string
          doc_id: string
          similarity: number
        }[]
      }
      prune_rate_limits: { Args: never; Returns: number }
      public_supplier_catalogue: {
        Args: { p_limit?: number; p_offset?: number; p_slug: string }
        Returns: Json
      }
      public_supplier_catalogue_by_version: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_slug: string
          p_version: number
        }
        Returns: Json
      }
      public_supplier_catalogue_count: {
        Args: { p_slug: string }
        Returns: number
      }
      public_supplier_catalogue_versions: {
        Args: { p_slug: string }
        Returns: {
          catalogue_id: string
          currency: string
          original_filename: string
          public_title: string
          status: string
          total_items: number
          uploaded_at: string
          valid_from: string
          valid_until: string
          version: number
        }[]
      }
      public_supplier_directory: { Args: never; Returns: Json }
      public_supplier_read: { Args: { p_slug: string }; Returns: Json }
      reclaim_stale_dispatching_messages: {
        Args: { p_stale_minutes?: number }
        Returns: number
      }
      reconcile_company_component_limit: {
        Args: { p_company_id: string }
        Returns: {
          deactivated_count: number
        }[]
      }
      refund_ai_scan_points: { Args: { p_job_id: string }; Returns: boolean }
      replace_customer_quote_lines: {
        Args: { p_company_id: string; p_lines: Json; p_quote_id: string }
        Returns: undefined
      }
      requeue_stale_scan_jobs: {
        Args: { p_timeout_seconds?: number }
        Returns: {
          failed_count: number
          requeued_count: number
        }[]
      }
      require_attachment_slot: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      require_catalog_slot: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      require_component_slot: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      require_flashing_slot: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      require_invoice_slot: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      require_order_slot: { Args: { p_company_id: string }; Returns: undefined }
      reset_ai_assist_points: {
        Args: { p_company_id: string }
        Returns: undefined
      }
      sa_admit_run: {
        Args: {
          p_client_request_id: string
          p_conversation_id: string
          p_user_message: string
        }
        Returns: {
          error_code: string
          message_id: string
          ok: boolean
          run_id: string
          status: string
        }[]
      }
      sa_check_turn_quota: {
        Args: { p_company_id: string }
        Returns: {
          allowed: boolean
          cap: number
          used: number
        }[]
      }
      sa_finish_run: {
        Args: {
          p_assistant_content?: string
          p_error_code?: string
          p_run_id: string
          p_status: string
          p_tokens_in?: number
          p_tokens_out?: number
        }
        Returns: boolean
      }
      sa_get_state: {
        Args: { p_conversation_id: string }
        Returns: {
          active_run_id: string
          conversation_id: string
          messages: Json
          run_status: string
        }[]
      }
      sa_user_company_id: { Args: never; Returns: string }
      save_takeoff_atomic: {
        Args: { p_payload: Json; p_quote_id: string }
        Returns: undefined
      }
      save_takeoff_atomic_internal: {
        Args: { p_payload: Json; p_quote_id: string }
        Returns: undefined
      }
      search_catalog_rows: {
        Args: {
          p_catalog_id: string
          p_company_id: string
          p_limit?: number
          p_query: string
        }
        Returns: {
          catalog_id: string
          catalog_name: string
          id: string
          raw_row: Json
          row_index: number
          search_text: string
        }[]
      }
      seed_starter_components: {
        Args: { p_collection_id: string; p_company_id: string; p_rows: Json }
        Returns: number
      }
      set_calibration_flag: {
        Args: {
          p_company_id: string
          p_enabled: boolean
          p_updated_by?: string
        }
        Returns: undefined
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      smart_assistant_enabled: {
        Args: { p_company_id: string }
        Returns: boolean
      }
      smart_assistant_override_state: {
        Args: { p_company_id: string }
        Returns: string
      }
      submit_ai_scan_job: {
        Args: {
          p_canvas_height?: number
          p_canvas_width?: number
          p_company_id: string
          p_idempotency_key: string
          p_image_data: string
          p_page_id: string
          p_quality: string
          p_quote_id: string
          p_user_id: string
        }
        Returns: {
          error: string
          is_existing: boolean
          job_id: string
          point_limit: number
          points_cost: number
          points_remaining: number
          status: string
        }[]
      }
      supplier_publish_update: {
        Args: {
          p_library_id: string
          p_publishing_user?: string
          p_snapshot: Json
        }
        Returns: {
          changes_recorded: number
          message: string
          new_version: number
          ok: boolean
        }[]
      }
      update_scan_stage: {
        Args: {
          p_intermediate_result?: Json
          p_job_id: string
          p_stage: string
        }
        Returns: boolean
      }
      user_belongs_to_company: {
        Args: { target_company_id: string }
        Returns: boolean
      }
      validate_takeoff_library_readiness: {
        Args: { p_collection_id: string; p_supplier_id: string }
        Returns: {
          is_ready: boolean
          issues: string[]
        }[]
      }
    }
    Enums: {
      alert_status: "active" | "todo" | "archived"
      component_type: "main" | "extra"
      input_mode: "final" | "calculated"
      invoice_status:
        | "draft"
        | "sent"
        | "viewed"
        | "payment_reported"
        | "paid"
        | "disputed"
        | "cancelled"
      line_type: "component" | "custom" | "roof_area_header"
      measurement_system: "metric" | "imperial" | "imperial_ft" | "imperial_rs"
      measurement_type:
        | "area"
        | "linear"
        | "quantity"
        | "fixed"
        | "lineal"
        | "length_x_height"
        | "volume"
        | "hours_days"
        | "count"
        | "curved_line"
        | "irregular_area"
        | "multi_lineal"
        | "multi_lineal_lxh"
        | "volume_3d"
        | "length_x_height_freestyle"
        | "multi_lineal_lxh_freestyle"
      pitch_type: "none" | "rafter" | "valley_hip"
      pricing_strategy:
        | "per_unit"
        | "per_pack_length"
        | "per_pack_area"
        | "per_pack_coverage"
        | "per_pack_volume"
      quote_status:
        | "draft"
        | "confirmed"
        | "sent"
        | "accepted"
        | "declined"
        | "expired"
        | "archived"
      trade:
        | "roofing"
        | "generic"
        | "cladding"
        | "electrical"
        | "plumbing"
        | "landscaping"
        | "flooring"
        | "tiling"
        | "foundations"
        | "insulation"
        | "painting"
        | "fencing"
        | "concrete"
        | "construction"
        | "solar"
      waste_type: "percent" | "fixed" | "none" | "fixed_per_segment"
      waste_unit: "percent" | "flat" | "flat_per_segment"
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
      alert_status: ["active", "todo", "archived"],
      component_type: ["main", "extra"],
      input_mode: ["final", "calculated"],
      invoice_status: [
        "draft",
        "sent",
        "viewed",
        "payment_reported",
        "paid",
        "disputed",
        "cancelled",
      ],
      line_type: ["component", "custom", "roof_area_header"],
      measurement_system: ["metric", "imperial", "imperial_ft", "imperial_rs"],
      measurement_type: [
        "area",
        "linear",
        "quantity",
        "fixed",
        "lineal",
        "length_x_height",
        "volume",
        "hours_days",
        "count",
        "curved_line",
        "irregular_area",
        "multi_lineal",
        "multi_lineal_lxh",
        "volume_3d",
        "length_x_height_freestyle",
        "multi_lineal_lxh_freestyle",
      ],
      pitch_type: ["none", "rafter", "valley_hip"],
      pricing_strategy: [
        "per_unit",
        "per_pack_length",
        "per_pack_area",
        "per_pack_coverage",
        "per_pack_volume",
      ],
      quote_status: [
        "draft",
        "confirmed",
        "sent",
        "accepted",
        "declined",
        "expired",
        "archived",
      ],
      trade: [
        "roofing",
        "generic",
        "cladding",
        "electrical",
        "plumbing",
        "landscaping",
        "flooring",
        "tiling",
        "foundations",
        "insulation",
        "painting",
        "fencing",
        "concrete",
        "construction",
        "solar",
      ],
      waste_type: ["percent", "fixed", "none", "fixed_per_segment"],
      waste_unit: ["percent", "flat", "flat_per_segment"],
    },
  },
} as const
