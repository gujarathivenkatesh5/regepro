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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      access_permissions: {
        Row: {
          area: string | null
          category: string
          created_at: string
          description: string
          enforcement: string
          key: string
          label: string
          parent_feature: string | null
          plan_gated: boolean
          position: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area?: string | null
          category: string
          created_at?: string
          description?: string
          enforcement?: string
          key: string
          label: string
          parent_feature?: string | null
          plan_gated?: boolean
          position?: number
          status?: string
          updated_at?: string
        }
        Update: {
          area?: string | null
          category?: string
          created_at?: string
          description?: string
          enforcement?: string
          key?: string
          label?: string
          parent_feature?: string | null
          plan_gated?: boolean
          position?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      account_controls: {
        Row: {
          changed_at: string
          changed_by: string | null
          reason: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          reason?: string
          status?: string
          user_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          reason?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_access_actions: {
        Row: {
          admin_id: string
          created_at: string
          id: number
          operation: string
          row_ref: string
          session_id: string
          table_name: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          created_at?: string
          id?: number
          operation: string
          row_ref?: string
          session_id: string
          table_name: string
          target_id: string
          target_type: string
        }
        Update: {
          admin_id?: string
          created_at?: string
          id?: number
          operation?: string
          row_ref?: string
          session_id?: string
          table_name?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_access_actions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "admin_access_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_access_sessions: {
        Row: {
          admin_id: string
          end_reason: string
          ended_at: string | null
          expires_at: string
          id: string
          ip: string
          reason: string
          started_at: string
          target_id: string
          target_label: string
          target_type: string
          user_agent: string
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          end_reason?: string
          ended_at?: string | null
          expires_at: string
          id?: string
          ip?: string
          reason: string
          started_at?: string
          target_id: string
          target_label?: string
          target_type: string
          user_agent?: string
        }
        Update: {
          admin_id?: string
          end_reason?: string
          ended_at?: string | null
          expires_at?: string
          id?: string
          ip?: string
          reason?: string
          started_at?: string
          target_id?: string
          target_label?: string
          target_type?: string
          user_agent?: string
        }
        Relationships: []
      }
      admin_action_audit: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string
          batch_id: string | null
          business_id: string | null
          campaign_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: number
          module: string
          new_status: string
          permission: string
          prev_status: string
          reason: string
          result: string
          target_id: string
          target_label: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string
          batch_id?: string | null
          business_id?: string | null
          campaign_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          module: string
          new_status?: string
          permission?: string
          prev_status?: string
          reason?: string
          result?: string
          target_id?: string
          target_label?: string
          target_type?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string
          batch_id?: string | null
          business_id?: string | null
          campaign_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          module?: string
          new_status?: string
          permission?: string
          prev_status?: string
          reason?: string
          result?: string
          target_id?: string
          target_label?: string
          target_type?: string
        }
        Relationships: []
      }
      admin_bi_settings: {
        Row: {
          alert_rules: NonNullable<Json>
          health_rules: NonNullable<Json>
          id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          alert_rules?: NonNullable<Json>
          health_rules?: NonNullable<Json>
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alert_rules?: NonNullable<Json>
          health_rules?: NonNullable<Json>
          id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      admin_notification_prefs: {
        Row: {
          muted: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          muted?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          muted?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_notification_reads: {
        Row: {
          notification_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "admin_notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_notifications: {
        Row: {
          batch_id: string | null
          body: string
          business_id: string | null
          business_name: string | null
          campaign_id: string | null
          category: string
          created_at: string
          event_key: string
          id: string
          inventory_id: string | null
          lead_code: string | null
          lead_id: string | null
          link: string | null
          qr_id: string | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          body?: string
          business_id?: string | null
          business_name?: string | null
          campaign_id?: string | null
          category: string
          created_at?: string
          event_key: string
          id?: string
          inventory_id?: string | null
          lead_code?: string | null
          lead_id?: string | null
          link?: string | null
          qr_id?: string | null
          status?: string
          title: string
        }
        Update: {
          batch_id?: string | null
          body?: string
          business_id?: string | null
          business_name?: string | null
          campaign_id?: string | null
          category?: string
          created_at?: string
          event_key?: string
          id?: string
          inventory_id?: string | null
          lead_code?: string | null
          lead_id?: string | null
          link?: string | null
          qr_id?: string | null
          status?: string
          title?: string
        }
        Relationships: []
      }
      affiliate_attribution_decisions: {
        Row: {
          business_id: string
          coupon_affiliate_id: string | null
          coupon_code: string | null
          created_at: string
          credited_affiliate_id: string | null
          id: string
          link_affiliate_id: string | null
          payment_id: string | null
          reason: string
          strategy: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          coupon_affiliate_id?: string | null
          coupon_code?: string | null
          created_at?: string
          credited_affiliate_id?: string | null
          id?: string
          link_affiliate_id?: string | null
          payment_id?: string | null
          reason: string
          strategy: string
        }
        Update: {
          business_id?: string
          coupon_affiliate_id?: string | null
          coupon_code?: string | null
          created_at?: string
          credited_affiliate_id?: string | null
          id?: string
          link_affiliate_id?: string | null
          payment_id?: string | null
          reason?: string
          strategy?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_attribution_decisions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_attribution_decisions_coupon_affiliate_id_fkey"
            columns: ["coupon_affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_attribution_decisions_credited_affiliate_id_fkey"
            columns: ["credited_affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_attribution_decisions_link_affiliate_id_fkey"
            columns: ["link_affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_attribution_decisions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_commission_rules: {
        Row: {
          active: boolean
          affiliate_id: string | null
          commission_type: string
          created_at: string
          created_by: string | null
          ends_on: string | null
          fixed_paise: number
          hold_days: number | null
          id: string
          min_payment_paise: number
          note: string
          percent: number
          plan_id: string | null
          recurring: boolean
          recurring_payments: number | null
          starts_on: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          affiliate_id?: string | null
          commission_type?: string
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          fixed_paise?: number
          hold_days?: number | null
          id?: string
          min_payment_paise?: number
          note?: string
          percent?: number
          plan_id?: string | null
          recurring?: boolean
          recurring_payments?: number | null
          starts_on?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          affiliate_id?: string | null
          commission_type?: string
          created_at?: string
          created_by?: string | null
          ends_on?: string | null
          fixed_paise?: number
          hold_days?: number | null
          id?: string
          min_payment_paise?: number
          note?: string
          percent?: number
          plan_id?: string | null
          recurring?: boolean
          recurring_payments?: number | null
          starts_on?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_commission_rules_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commission_rules_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_commissions: {
        Row: {
          affiliate_id: string
          amount_paise: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          hold_until: string | null
          id: string
          note: string
          payment_id: string
          payout_id: string | null
          referral_id: string | null
          rule_id: string | null
          rule_snapshot: Json | null
          status: string
        }
        ComputedFields: never
        Insert: {
          affiliate_id: string
          amount_paise: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          hold_until?: string | null
          id?: string
          note?: string
          payment_id: string
          payout_id?: string | null
          referral_id?: string | null
          rule_id?: string | null
          rule_snapshot?: Json | null
          status?: string
        }
        Update: {
          affiliate_id?: string
          amount_paise?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          hold_until?: string | null
          id?: string
          note?: string
          payment_id?: string
          payout_id?: string | null
          referral_id?: string | null
          rule_id?: string | null
          rule_snapshot?: Json | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_commissions_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "platform_referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commissions_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "affiliate_commission_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_lead_history: {
        Row: {
          admin_remark: string
          affiliate_note: string
          changed_by: string | null
          created_at: string
          id: string
          lead_id: string
          new_status: string
          old_status: string | null
        }
        ComputedFields: never
        Insert: {
          admin_remark?: string
          affiliate_note?: string
          changed_by?: string | null
          created_at?: string
          id?: string
          lead_id: string
          new_status: string
          old_status?: string | null
        }
        Update: {
          admin_remark?: string
          affiliate_note?: string
          changed_by?: string | null
          created_at?: string
          id?: string
          lead_id?: string
          new_status?: string
          old_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_lead_history_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "affiliate_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_leads: {
        Row: {
          admin_note: string
          affiliate_id: string
          affiliate_note: string
          business_name: string
          category: string
          city: string
          contact_name: string
          created_at: string
          email: string
          follow_up_on: string | null
          id: string
          notes: string
          phone: string
          phone_key: string
          state: string
          status: string
          updated_at: string
          website: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          affiliate_id: string
          affiliate_note?: string
          business_name: string
          category?: string
          city?: string
          contact_name?: string
          created_at?: string
          email?: string
          follow_up_on?: string | null
          id?: string
          notes?: string
          phone: string
          phone_key: string
          state?: string
          status?: string
          updated_at?: string
          website?: string
          whatsapp?: string
        }
        Update: {
          admin_note?: string
          affiliate_id?: string
          affiliate_note?: string
          business_name?: string
          category?: string
          city?: string
          contact_name?: string
          created_at?: string
          email?: string
          follow_up_on?: string | null
          id?: string
          notes?: string
          phone?: string
          phone_key?: string
          state?: string
          status?: string
          updated_at?: string
          website?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_leads_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_link_clicks: {
        Row: {
          affiliate_id: string
          created_at: string
          day: string
          id: string
          path: string
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          affiliate_id: string
          created_at?: string
          day?: string
          id?: string
          path?: string
          visitor_hash: string
        }
        Update: {
          affiliate_id?: string
          created_at?: string
          day?: string
          id?: string
          path?: string
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_link_clicks_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_payout_requests: {
        Row: {
          admin_note: string
          affiliate_id: string
          amount_paise: number
          commission_ids: string[]
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          method: string
          payout_details: string
          payout_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          affiliate_id: string
          amount_paise: number
          commission_ids: string[]
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          method?: string
          payout_details?: string
          payout_id?: string | null
          status?: string
        }
        Update: {
          admin_note?: string
          affiliate_id?: string
          amount_paise?: number
          commission_ids?: string[]
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          method?: string
          payout_details?: string
          payout_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_payout_requests_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_payout_requests_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payout_records"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_referral_corrections: {
        Row: {
          action: string
          admin_note: string
          business_id: string
          commissions_created: number
          created_at: string
          created_by: string
          id: string
          new_affiliate_id: string | null
          new_code_id: string | null
          pending_rejected: number
          previous_affiliate_id: string | null
          previous_code_id: string | null
          reason: string
          referral_id: string | null
          settled_kept: number
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_note?: string
          business_id: string
          commissions_created?: number
          created_at?: string
          created_by?: string
          id?: string
          new_affiliate_id?: string | null
          new_code_id?: string | null
          pending_rejected?: number
          previous_affiliate_id?: string | null
          previous_code_id?: string | null
          reason: string
          referral_id?: string | null
          settled_kept?: number
        }
        Update: {
          action?: string
          admin_note?: string
          business_id?: string
          commissions_created?: number
          created_at?: string
          created_by?: string
          id?: string
          new_affiliate_id?: string | null
          new_code_id?: string | null
          pending_rejected?: number
          previous_affiliate_id?: string | null
          previous_code_id?: string | null
          reason?: string
          referral_id?: string | null
          settled_kept?: number
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_referral_corrections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_referral_corrections_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "platform_referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliates: {
        Row: {
          admin_note: string
          channels: string
          city: string
          code: string
          commission_type: string
          commission_value: number
          country: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          email: string
          experience: string
          id: string
          join_reason: string
          name: string
          organization: string
          payout_note: string
          phone: string
          recurring: boolean
          rejection_reason: string
          state: string
          status: string
          terms_accepted_at: string | null
          updated_at: string
          user_id: string
          website: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          channels?: string
          city?: string
          code?: string
          commission_type?: string
          commission_value?: number
          country?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          email: string
          experience?: string
          id?: string
          join_reason?: string
          name: string
          organization?: string
          payout_note?: string
          phone?: string
          recurring?: boolean
          rejection_reason?: string
          state?: string
          status?: string
          terms_accepted_at?: string | null
          updated_at?: string
          user_id: string
          website?: string
          whatsapp?: string
        }
        Update: {
          admin_note?: string
          channels?: string
          city?: string
          code?: string
          commission_type?: string
          commission_value?: number
          country?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          email?: string
          experience?: string
          id?: string
          join_reason?: string
          name?: string
          organization?: string
          payout_note?: string
          phone?: string
          recurring?: boolean
          rejection_reason?: string
          state?: string
          status?: string
          terms_accepted_at?: string | null
          updated_at?: string
          user_id?: string
          website?: string
          whatsapp?: string
        }
        Relationships: []
      }
      ai_access_mode_policy: {
        Row: {
          account_level: string
          enabled: boolean
          mode: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          account_level: string
          enabled?: boolean
          mode: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          account_level?: string
          enabled?: boolean
          mode?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_business_counters: {
        Row: {
          budget_alert_month: string
          business_id: string
          day: string
          day_requests: number
          minute_requests: number
          minute_start: string
          month: string
          month_cost: number
          month_requests: number
        }
        ComputedFields: never
        Insert: {
          budget_alert_month?: string
          business_id: string
          day?: string
          day_requests?: number
          minute_requests?: number
          minute_start?: string
          month?: string
          month_cost?: number
          month_requests?: number
        }
        Update: {
          budget_alert_month?: string
          business_id?: string
          day?: string
          day_requests?: number
          minute_requests?: number
          minute_start?: string
          month?: string
          month_cost?: number
          month_requests?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_business_counters_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_call_logs: {
        Row: {
          billing_owner_id: string | null
          billing_owner_type: string | null
          business_id: string | null
          created_at: string
          error: string
          error_kind: string
          est_cost: number | null
          fallback: boolean
          fallback_reason: string | null
          feature: string
          id: number
          input_tokens: number | null
          is_test: boolean
          key_id: string | null
          model: string
          ms: number
          ok: boolean
          output_tokens: number | null
          provider: string
          provider_id: string | null
          request_id: string | null
          scope: string
          source: string | null
          task: string
        }
        ComputedFields: never
        Insert: {
          billing_owner_id?: string | null
          billing_owner_type?: string | null
          business_id?: string | null
          created_at?: string
          error?: string
          error_kind?: string
          est_cost?: number | null
          fallback?: boolean
          fallback_reason?: string | null
          feature?: string
          id?: never
          input_tokens?: number | null
          is_test?: boolean
          key_id?: string | null
          model: string
          ms?: number
          ok: boolean
          output_tokens?: number | null
          provider: string
          provider_id?: string | null
          request_id?: string | null
          scope?: string
          source?: string | null
          task: string
        }
        Update: {
          billing_owner_id?: string | null
          billing_owner_type?: string | null
          business_id?: string | null
          created_at?: string
          error?: string
          error_kind?: string
          est_cost?: number | null
          fallback?: boolean
          fallback_reason?: string | null
          feature?: string
          id?: never
          input_tokens?: number | null
          is_test?: boolean
          key_id?: string | null
          model?: string
          ms?: number
          ok?: boolean
          output_tokens?: number | null
          provider?: string
          provider_id?: string | null
          request_id?: string | null
          scope?: string
          source?: string | null
          task?: string
        }
        Relationships: []
      }
      ai_chat_conversations: {
        Row: {
          archived: boolean
          assistant: string
          business_id: string
          created_at: string
          id: string
          language: string
          pinned: boolean
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          assistant?: string
          business_id: string
          created_at?: string
          id?: string
          language?: string
          pinned?: boolean
          title?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          archived?: boolean
          assistant?: string
          business_id?: string
          created_at?: string
          id?: string
          language?: string
          pinned?: boolean
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_chat_conversations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_chat_messages: {
        Row: {
          business_id: string
          content: string
          conversation_id: string
          created_at: string
          id: string
          model: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          model?: string | null
          role: string
          user_id?: string
        }
        Update: {
          business_id?: string
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          model?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_chat_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "ai_chat_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_feature_routes: {
        Row: {
          backup_model: string
          backup_provider_id: string | null
          business_id: string | null
          byok_policy: string
          fallback_to_builtin: boolean
          feature: string
          id: string
          key_group: string
          model: string
          model_pool: NonNullable<Json>
          provider_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          backup_model?: string
          backup_provider_id?: string | null
          business_id?: string | null
          byok_policy?: string
          fallback_to_builtin?: boolean
          feature: string
          id?: string
          key_group?: string
          model?: string
          model_pool?: NonNullable<Json>
          provider_id?: string | null
          updated_at?: string
        }
        Update: {
          backup_model?: string
          backup_provider_id?: string | null
          business_id?: string | null
          byok_policy?: string
          fallback_to_builtin?: boolean
          feature?: string
          id?: string
          key_group?: string
          model?: string
          model_pool?: NonNullable<Json>
          provider_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_feature_routes_backup_provider_id_fkey"
            columns: ["backup_provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feature_routes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feature_routes_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_idempotency: {
        Row: {
          business_id: string | null
          created_at: string
          feature: string
          request_key: string
          result: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          feature?: string
          request_key: string
          result?: string | null
          status?: string
        }
        Update: {
          business_id?: string | null
          created_at?: string
          feature?: string
          request_key?: string
          result?: string | null
          status?: string
        }
        Relationships: []
      }
      ai_key_batch_jobs: {
        Row: {
          business_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          expected_count: number
          file_name: string
          id: string
          lease_until: string | null
          safe_error: string
          scope: string
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by: string
          expected_count: number
          file_name?: string
          id?: string
          lease_until?: string | null
          safe_error?: string
          scope: string
          status?: string
        }
        Update: {
          business_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          expected_count?: number
          file_name?: string
          id?: string
          lease_until?: string | null
          safe_error?: string
          scope?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_key_batch_jobs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_key_batch_records: {
        Row: {
          ciphertext: string | null
          fingerprint: string
          id: string
          iv: string | null
          job_id: string
          key_id: string | null
          label: string
          last4: string
          provider_id: string
          row_number: number
          safe_error: string
          status: string
        }
        ComputedFields: never
        Insert: {
          ciphertext?: string | null
          fingerprint: string
          id?: string
          iv?: string | null
          job_id: string
          key_id?: string | null
          label: string
          last4: string
          provider_id: string
          row_number: number
          safe_error?: string
          status?: string
        }
        Update: {
          ciphertext?: string | null
          fingerprint?: string
          id?: string
          iv?: string | null
          job_id?: string
          key_id?: string | null
          label?: string
          last4?: string
          provider_id?: string
          row_number?: number
          safe_error?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_key_batch_records_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "ai_key_batch_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_key_batch_records_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "ai_provider_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_key_batch_records_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_key_import_jobs: {
        Row: {
          business_id: string
          completed_at: string | null
          created_at: string
          created_by: string
          duplicate_count: number
          errors: NonNullable<Json>
          expected_count: number
          failed_count: number
          fingerprints_ready: boolean
          id: string
          imported_count: number
          next_offset: number
          provider_id: string
          source_file_name: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          completed_at?: string | null
          created_at?: string
          created_by: string
          duplicate_count?: number
          errors?: NonNullable<Json>
          expected_count: number
          failed_count?: number
          fingerprints_ready?: boolean
          id?: string
          imported_count?: number
          next_offset?: number
          provider_id: string
          source_file_name?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          duplicate_count?: number
          errors?: NonNullable<Json>
          expected_count?: number
          failed_count?: number
          fingerprints_ready?: boolean
          id?: string
          imported_count?: number
          next_offset?: number
          provider_id?: string
          source_file_name?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_key_import_jobs_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_log_cleanup_runs: {
        Row: {
          actor_id: string | null
          created_at: string
          deleted_count: number
          error: string
          filters: NonNullable<Json>
          id: string
          mode: string
          protected_count: number
          reason: string
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          deleted_count?: number
          error?: string
          filters?: NonNullable<Json>
          id?: string
          mode: string
          protected_count?: number
          reason?: string
          status?: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          deleted_count?: number
          error?: string
          filters?: NonNullable<Json>
          id?: string
          mode?: string
          protected_count?: number
          reason?: string
          status?: string
        }
        Relationships: []
      }
      ai_model_key_tests: {
        Row: {
          avg_latency_ms: number | null
          business_id: string | null
          consecutive_failures: number
          excluded_until: string | null
          failure_count: number
          key_id: string
          key_version: string | null
          last_failure_at: string | null
          last_failure_kind: string | null
          last_latency_ms: number | null
          last_success_at: string | null
          last_ttft_ms: number | null
          model_id: string
          recent_latencies: number[]
          recent_outcomes: boolean[]
          recent_ttfts: number[]
          scope: string
          speed_checked_at: string | null
          success_count: number
          test_error: string | null
          test_status: string
          tested_at: string | null
        }
        ComputedFields: never
        Insert: {
          avg_latency_ms?: number | null
          business_id?: string | null
          consecutive_failures?: number
          excluded_until?: string | null
          failure_count?: number
          key_id: string
          key_version?: string | null
          last_failure_at?: string | null
          last_failure_kind?: string | null
          last_latency_ms?: number | null
          last_success_at?: string | null
          last_ttft_ms?: number | null
          model_id: string
          recent_latencies?: number[]
          recent_outcomes?: boolean[]
          recent_ttfts?: number[]
          scope: string
          speed_checked_at?: string | null
          success_count?: number
          test_error?: string | null
          test_status?: string
          tested_at?: string | null
        }
        Update: {
          avg_latency_ms?: number | null
          business_id?: string | null
          consecutive_failures?: number
          excluded_until?: string | null
          failure_count?: number
          key_id?: string
          key_version?: string | null
          last_failure_at?: string | null
          last_failure_kind?: string | null
          last_latency_ms?: number | null
          last_success_at?: string | null
          last_ttft_ms?: number | null
          model_id?: string
          recent_latencies?: number[]
          recent_outcomes?: boolean[]
          recent_ttfts?: number[]
          scope?: string
          speed_checked_at?: string | null
          success_count?: number
          test_error?: string | null
          test_status?: string
          tested_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_model_key_tests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_model_key_tests_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "ai_provider_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_model_key_tests_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: false
            referencedRelation: "ai_models"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_model_sync_runs: {
        Row: {
          added: number
          errors: NonNullable<Json>
          finished_at: string | null
          id: number
          providers: number
          started_at: string
          trigger: string
        }
        ComputedFields: never
        Insert: {
          added?: number
          errors?: NonNullable<Json>
          finished_at?: string | null
          id?: never
          providers?: number
          started_at?: string
          trigger?: string
        }
        Update: {
          added?: number
          errors?: NonNullable<Json>
          finished_at?: string | null
          id?: never
          providers?: number
          started_at?: string
          trigger?: string
        }
        Relationships: []
      }
      ai_model_test_runs: {
        Row: {
          assigned: number
          business_id: string | null
          created_at: string
          created_by: string
          failed: number
          id: string
          items: NonNullable<Json>
          lease: string | null
          next_offset: number
          passed: number
          provider_id: string | null
          safe_error: string | null
          skipped: number
          status: string
          tested: number
          updated_at: string
          working: number
        }
        ComputedFields: never
        Insert: {
          assigned?: number
          business_id?: string | null
          created_at?: string
          created_by: string
          failed?: number
          id?: string
          items?: NonNullable<Json>
          lease?: string | null
          next_offset?: number
          passed?: number
          provider_id?: string | null
          safe_error?: string | null
          skipped?: number
          status?: string
          tested?: number
          updated_at?: string
          working?: number
        }
        Update: {
          assigned?: number
          business_id?: string | null
          created_at?: string
          created_by?: string
          failed?: number
          id?: string
          items?: NonNullable<Json>
          lease?: string | null
          next_offset?: number
          passed?: number
          provider_id?: string | null
          safe_error?: string | null
          skipped?: number
          status?: string
          tested?: number
          updated_at?: string
          working?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_model_test_runs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_model_test_runs_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_models: {
        Row: {
          alias: string | null
          capabilities: string[]
          context_window: number | null
          created_at: string
          id: string
          label: string
          last_seen_at: string | null
          last_tested_at: string | null
          manual: boolean
          max_output: number | null
          model_id: string
          model_type: string
          price_in_per_m: number | null
          price_out_per_m: number | null
          provider_id: string
          status: string
          test_error: string | null
          test_ok: boolean | null
          test_status: string
          tested_key_id: string | null
        }
        ComputedFields: never
        Insert: {
          alias?: string | null
          capabilities?: string[]
          context_window?: number | null
          created_at?: string
          id?: string
          label?: string
          last_seen_at?: string | null
          last_tested_at?: string | null
          manual?: boolean
          max_output?: number | null
          model_id: string
          model_type?: string
          price_in_per_m?: number | null
          price_out_per_m?: number | null
          provider_id: string
          status?: string
          test_error?: string | null
          test_ok?: boolean | null
          test_status?: string
          tested_key_id?: string | null
        }
        Update: {
          alias?: string | null
          capabilities?: string[]
          context_window?: number | null
          created_at?: string
          id?: string
          label?: string
          last_seen_at?: string | null
          last_tested_at?: string | null
          manual?: boolean
          max_output?: number | null
          model_id?: string
          model_type?: string
          price_in_per_m?: number | null
          price_out_per_m?: number | null
          provider_id?: string
          status?: string
          test_error?: string | null
          test_ok?: boolean | null
          test_status?: string
          tested_key_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_models_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_platform_settings: {
        Row: {
          byok_available: boolean
          fallback_model: string | null
          fallback_provider_id: string | null
          hybrid_order: string
          id: number
          last_speed_check_at: string | null
          last_sync_at: string | null
          live_writing_default: Json | null
          log_retention_days: number
          min_success_rate: number
          model_selection: string
          new_business_byok: boolean
          onboarding_ai_step: string
          platform_fallback_enabled: boolean
          speed_check_hours: number
          strategy: string
          sync_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          byok_available?: boolean
          fallback_model?: string | null
          fallback_provider_id?: string | null
          hybrid_order?: string
          id?: number
          last_speed_check_at?: string | null
          last_sync_at?: string | null
          live_writing_default?: Json | null
          log_retention_days?: number
          min_success_rate?: number
          model_selection?: string
          new_business_byok?: boolean
          onboarding_ai_step?: string
          platform_fallback_enabled?: boolean
          speed_check_hours?: number
          strategy?: string
          sync_enabled?: boolean
          updated_at?: string
        }
        Update: {
          byok_available?: boolean
          fallback_model?: string | null
          fallback_provider_id?: string | null
          hybrid_order?: string
          id?: number
          last_speed_check_at?: string | null
          last_sync_at?: string | null
          live_writing_default?: Json | null
          log_retention_days?: number
          min_success_rate?: number
          model_selection?: string
          new_business_byok?: boolean
          onboarding_ai_step?: string
          platform_fallback_enabled?: boolean
          speed_check_hours?: number
          strategy?: string
          sync_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_platform_settings_fallback_provider_id_fkey"
            columns: ["fallback_provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_provider_keys: {
        Row: {
          active: boolean
          allowed_models: string[]
          branch_ids: string[]
          business_id: string | null
          ciphertext: string
          cooldown_until: string | null
          created_at: string
          daily_limit: number | null
          disabled_reason: string
          discovered_model_count: number
          discovery_error: string | null
          discovery_status: string
          fingerprint: string | null
          id: string
          iv: string
          key_group: string
          label: string
          last_discovered_at: string | null
          last_error: string
          last_success_at: string | null
          last_test_at: string | null
          last_test_ok: boolean | null
          last_used_at: string | null
          last4: string
          monthly_limit: number | null
          priority: number
          provider_id: string
          role: string
          rotate_by: string | null
          rotated_at: string | null
          scope: string
          used_count: number
          used_day: string
          used_month: string
          used_today: number
          weight: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          allowed_models?: string[]
          branch_ids?: string[]
          business_id?: string | null
          ciphertext: string
          cooldown_until?: string | null
          created_at?: string
          daily_limit?: number | null
          disabled_reason?: string
          discovered_model_count?: number
          discovery_error?: string | null
          discovery_status?: string
          fingerprint?: string | null
          id?: string
          iv: string
          key_group?: string
          label: string
          last_discovered_at?: string | null
          last_error?: string
          last_success_at?: string | null
          last_test_at?: string | null
          last_test_ok?: boolean | null
          last_used_at?: string | null
          last4: string
          monthly_limit?: number | null
          priority?: number
          provider_id: string
          role?: string
          rotate_by?: string | null
          rotated_at?: string | null
          scope?: string
          used_count?: number
          used_day?: string
          used_month?: string
          used_today?: number
          weight?: number
        }
        Update: {
          active?: boolean
          allowed_models?: string[]
          branch_ids?: string[]
          business_id?: string | null
          ciphertext?: string
          cooldown_until?: string | null
          created_at?: string
          daily_limit?: number | null
          disabled_reason?: string
          discovered_model_count?: number
          discovery_error?: string | null
          discovery_status?: string
          fingerprint?: string | null
          id?: string
          iv?: string
          key_group?: string
          label?: string
          last_discovered_at?: string | null
          last_error?: string
          last_success_at?: string | null
          last_test_at?: string | null
          last_test_ok?: boolean | null
          last_used_at?: string | null
          last4?: string
          monthly_limit?: number | null
          priority?: number
          provider_id?: string
          role?: string
          rotate_by?: string | null
          rotated_at?: string | null
          scope?: string
          used_count?: number
          used_day?: string
          used_month?: string
          used_today?: number
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_provider_keys_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_provider_keys_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_providers: {
        Row: {
          active: boolean
          api_version: string | null
          auth_header: string
          base_url: string
          business_id: string | null
          business_owned: boolean
          catalogue_only: boolean
          categories: string[]
          chat_path: string | null
          circuit_open_until: string | null
          consecutive_failures: number
          created_at: string
          default_model: string
          deleted_at: string | null
          discovery_status: string
          docs_url: string
          extra_headers: NonNullable<Json>
          free_tier_note: string
          id: string
          is_custom: boolean
          last_verified_at: string | null
          max_retries: number
          models_path: string | null
          name: string
          notes: string
          org_id: string | null
          position: number
          pricing_url: string
          project_id: string | null
          protocol: string
          region: string | null
          slug: string | null
          timeout_ms: number
          updated_at: string
          verification: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          api_version?: string | null
          auth_header?: string
          base_url: string
          business_id?: string | null
          business_owned?: boolean
          catalogue_only?: boolean
          categories?: string[]
          chat_path?: string | null
          circuit_open_until?: string | null
          consecutive_failures?: number
          created_at?: string
          default_model?: string
          deleted_at?: string | null
          discovery_status?: string
          docs_url?: string
          extra_headers?: NonNullable<Json>
          free_tier_note?: string
          id?: string
          is_custom?: boolean
          last_verified_at?: string | null
          max_retries?: number
          models_path?: string | null
          name: string
          notes?: string
          org_id?: string | null
          position?: number
          pricing_url?: string
          project_id?: string | null
          protocol?: string
          region?: string | null
          slug?: string | null
          timeout_ms?: number
          updated_at?: string
          verification?: string
        }
        Update: {
          active?: boolean
          api_version?: string | null
          auth_header?: string
          base_url?: string
          business_id?: string | null
          business_owned?: boolean
          catalogue_only?: boolean
          categories?: string[]
          chat_path?: string | null
          circuit_open_until?: string | null
          consecutive_failures?: number
          created_at?: string
          default_model?: string
          deleted_at?: string | null
          discovery_status?: string
          docs_url?: string
          extra_headers?: NonNullable<Json>
          free_tier_note?: string
          id?: string
          is_custom?: boolean
          last_verified_at?: string | null
          max_retries?: number
          models_path?: string | null
          name?: string
          notes?: string
          org_id?: string | null
          position?: number
          pricing_url?: string
          project_id?: string | null
          protocol?: string
          region?: string | null
          slug?: string | null
          timeout_ms?: number
          updated_at?: string
          verification?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_providers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_request_history: {
        Row: {
          business_id: string | null
          completed_at: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_summary: string | null
          feature: string
          http_status: number | null
          id: string
          idempotency_key: string | null
          model: string | null
          operation: string
          provider: string | null
          provider_id: string | null
          provider_request_id: string | null
          request_id: string
          response_metadata: NonNullable<Json>
          status: string
          status_checked_at: string | null
          submitted_at: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          completed_at?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_summary?: string | null
          feature: string
          http_status?: number | null
          id?: string
          idempotency_key?: string | null
          model?: string | null
          operation?: string
          provider?: string | null
          provider_id?: string | null
          provider_request_id?: string | null
          request_id: string
          response_metadata?: NonNullable<Json>
          status?: string
          status_checked_at?: string | null
          submitted_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          business_id?: string | null
          completed_at?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_summary?: string | null
          feature?: string
          http_status?: number | null
          id?: string
          idempotency_key?: string | null
          model?: string | null
          operation?: string
          provider?: string | null
          provider_id?: string | null
          provider_request_id?: string | null
          request_id?: string
          response_metadata?: NonNullable<Json>
          status?: string
          status_checked_at?: string | null
          submitted_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_request_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_request_history_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_requests: {
        Row: {
          business_id: string
          created_at: string
          id: number
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: number
          visitor_hash: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: number
          visitor_hash?: string
        }
        Relationships: []
      }
      ai_routes: {
        Row: {
          active: boolean
          fallback_to_builtin: boolean
          model: string
          provider_id: string | null
          task: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          fallback_to_builtin?: boolean
          model?: string
          provider_id?: string | null
          task: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          fallback_to_builtin?: boolean
          model?: string
          provider_id?: string | null
          task?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_routes_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_rollups: {
        Row: {
          business_id: string
          calls: number
          day: string
          est_cost: number
          feature: string
          input_tokens: number
          model: string
          ok_calls: number
          output_tokens: number
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string
          calls?: number
          day: string
          est_cost?: number
          feature?: string
          input_tokens?: number
          model?: string
          ok_calls?: number
          output_tokens?: number
          provider?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          calls?: number
          day?: string
          est_cost?: number
          feature?: string
          input_tokens?: number
          model?: string
          ok_calls?: number
          output_tokens?: number
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      apple_wallet_devices: {
        Row: {
          created_at: string
          device_library_id: string
          pass_type_id: string
          push_token: string
          serial: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_library_id: string
          pass_type_id: string
          push_token: string
          serial: string
        }
        Update: {
          created_at?: string
          device_library_id?: string
          pass_type_id?: string
          push_token?: string
          serial?: string
        }
        Relationships: []
      }
      appointments: {
        Row: {
          branch_id: string | null
          business_id: string
          cancel_token: string | null
          capacity_override: boolean
          created_at: string
          created_by: string | null
          custom: NonNullable<Json>
          customer_email: string
          customer_id: string | null
          customer_name: string
          customer_phone: string
          deposit_amount: number
          deposit_paid: boolean
          ends_at: string
          guests: number
          id: string
          notes: string
          number: string
          override_by: string | null
          override_reason: string
          resource_id: string | null
          service_name: string
          source: string
          starts_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          cancel_token?: string | null
          capacity_override?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_email?: string
          customer_id?: string | null
          customer_name: string
          customer_phone?: string
          deposit_amount?: number
          deposit_paid?: boolean
          ends_at: string
          guests?: number
          id?: string
          notes?: string
          number?: string
          override_by?: string | null
          override_reason?: string
          resource_id?: string | null
          service_name?: string
          source?: string
          starts_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          cancel_token?: string | null
          capacity_override?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_email?: string
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string
          deposit_amount?: number
          deposit_paid?: boolean
          ends_at?: string
          guests?: number
          id?: string
          notes?: string
          number?: string
          override_by?: string | null
          override_reason?: string
          resource_id?: string | null
          service_name?: string
          source?: string
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
        ]
      }
      appreciation_qr_stats: {
        Row: {
          business_id: string
          last_scan_at: string | null
          scans: number
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          last_scan_at?: string | null
          scans?: number
          staff_id: string
        }
        Update: {
          business_id?: string
          last_scan_at?: string | null
          scans?: number
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appreciation_qr_stats_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appreciation_qr_stats_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      appreciation_settings: {
        Row: {
          allow_multiple: boolean
          business_id: string
          enabled: boolean
          intro_text: string
          staff_can_view: boolean
          staff_see_customer_name: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_multiple?: boolean
          business_id: string
          enabled?: boolean
          intro_text?: string
          staff_can_view?: boolean
          staff_see_customer_name?: boolean
          updated_at?: string
        }
        Update: {
          allow_multiple?: boolean
          business_id?: string
          enabled?: boolean
          intro_text?: string
          staff_can_view?: boolean
          staff_see_customer_name?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appreciation_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_requests: {
        Row: {
          amount: number | null
          business_id: string
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          details: string
          id: string
          kind: string
          ref_id: string | null
          ref_table: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          business_id: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          details?: string
          id?: string
          kind: string
          ref_id?: string | null
          ref_table?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          details?: string
          id?: string
          kind?: string
          ref_id?: string | null
          ref_table?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_rules: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          min_amount: number
          note: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          min_amount?: number
          note?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          min_amount?: number
          note?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_rules_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_corrections: {
        Row: {
          branch_id: string | null
          business_id: string
          check_in_at: string
          check_out_at: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          id: string
          reason: string
          staff_id: string
          status: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          check_in_at: string
          check_out_at?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          id?: string
          reason: string
          staff_id: string
          status?: string
          work_date: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          check_in_at?: string
          check_out_at?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          id?: string
          reason?: string
          staff_id?: string
          status?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_corrections_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_corrections_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_qr_events: {
        Row: {
          business_id: string
          created_at: string
          id: number
          outcome: string
          staff_id: string | null
          terminal_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: never
          outcome: string
          staff_id?: string | null
          terminal_id?: string | null
          user_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: never
          outcome?: string
          staff_id?: string | null
          terminal_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      attendance_records: {
        Row: {
          branch_id: string | null
          business_id: string
          check_in_at: string
          check_out_at: string | null
          created_at: string
          flags: string[]
          id: string
          in_accuracy_m: number | null
          in_distance_m: number | null
          in_lat: number | null
          in_lng: number | null
          in_qr_slot: number | null
          in_terminal_id: string | null
          out_accuracy_m: number | null
          out_distance_m: number | null
          out_lat: number | null
          out_lng: number | null
          out_qr_slot: number | null
          out_terminal_id: string | null
          review_note: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source: string
          staff_id: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          check_in_at?: string
          check_out_at?: string | null
          created_at?: string
          flags?: string[]
          id?: string
          in_accuracy_m?: number | null
          in_distance_m?: number | null
          in_lat?: number | null
          in_lng?: number | null
          in_qr_slot?: number | null
          in_terminal_id?: string | null
          out_accuracy_m?: number | null
          out_distance_m?: number | null
          out_lat?: number | null
          out_lng?: number | null
          out_qr_slot?: number | null
          out_terminal_id?: string | null
          review_note?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source?: string
          staff_id: string
          work_date: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          check_in_at?: string
          check_out_at?: string | null
          created_at?: string
          flags?: string[]
          id?: string
          in_accuracy_m?: number | null
          in_distance_m?: number | null
          in_lat?: number | null
          in_lng?: number | null
          in_qr_slot?: number | null
          in_terminal_id?: string | null
          out_accuracy_m?: number | null
          out_distance_m?: number | null
          out_lat?: number | null
          out_lng?: number | null
          out_qr_slot?: number | null
          out_terminal_id?: string | null
          review_note?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source?: string
          staff_id?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_in_terminal_id_fkey"
            columns: ["in_terminal_id"]
            isOneToOne: false
            referencedRelation: "attendance_terminals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_out_terminal_id_fkey"
            columns: ["out_terminal_id"]
            isOneToOne: false
            referencedRelation: "attendance_terminals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_terminal_secrets: {
        Row: {
          display_key: string
          secret: string
          terminal_id: string
        }
        ComputedFields: never
        Insert: {
          display_key: string
          secret: string
          terminal_id: string
        }
        Update: {
          display_key?: string
          secret?: string
          terminal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_terminal_secrets_terminal_id_fkey"
            columns: ["terminal_id"]
            isOneToOne: true
            referencedRelation: "attendance_terminals"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_terminals: {
        Row: {
          archived_at: string | null
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          credentials_changed_at: string
          id: string
          is_active: boolean
          last_seen_at: string | null
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          credentials_changed_at?: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          credentials_changed_at?: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_terminals_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_terminals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          business_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          business_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          business_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
        }
        Relationships: []
      }
      automation_queue: {
        Row: {
          action: NonNullable<Json>
          attempts: number
          automation_id: string | null
          business_id: string
          created_at: string
          event: string
          id: string
          kind: string
          last_error: string
          payload: NonNullable<Json>
          run_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          action?: NonNullable<Json>
          attempts?: number
          automation_id?: string | null
          business_id: string
          created_at?: string
          event: string
          id?: string
          kind: string
          last_error?: string
          payload?: NonNullable<Json>
          run_at?: string
          status?: string
        }
        Update: {
          action?: NonNullable<Json>
          attempts?: number
          automation_id?: string | null
          business_id?: string
          created_at?: string
          event?: string
          id?: string
          kind?: string
          last_error?: string
          payload?: NonNullable<Json>
          run_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_queue_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_queue_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_runs: {
        Row: {
          automation_id: string | null
          business_id: string
          created_at: string
          event: string
          id: string
          idempotency_key: string
          log: string
          ref_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          automation_id?: string | null
          business_id: string
          created_at?: string
          event: string
          id?: string
          idempotency_key: string
          log?: string
          ref_id?: string
          status: string
        }
        Update: {
          automation_id?: string | null
          business_id?: string
          created_at?: string
          event?: string
          id?: string
          idempotency_key?: string
          log?: string
          ref_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_runs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      automations: {
        Row: {
          actions: NonNullable<Json>
          active: boolean
          business_id: string
          conditions: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          last_run_at: string | null
          name: string
          run_count: number
          trigger_event: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actions?: NonNullable<Json>
          active?: boolean
          business_id: string
          conditions?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          last_run_at?: string | null
          name: string
          run_count?: number
          trigger_event: string
          updated_at?: string
        }
        Update: {
          actions?: NonNullable<Json>
          active?: boolean
          business_id?: string
          conditions?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          last_run_at?: string | null
          name?: string
          run_count?: number
          trigger_event?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      background_job_runs: {
        Row: {
          finished_at: string | null
          id: string
          job: string
          ok: boolean | null
          started_at: string
          started_by: string | null
          summary: string | null
          trigger: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          id?: string
          job: string
          ok?: boolean | null
          started_at?: string
          started_by?: string | null
          summary?: string | null
          trigger: string
        }
        Update: {
          finished_at?: string | null
          id?: string
          job?: string
          ok?: boolean | null
          started_at?: string
          started_by?: string | null
          summary?: string | null
          trigger?: string
        }
        Relationships: []
      }
      background_job_settings: {
        Row: {
          enabled: boolean
          job: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          job: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          job?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      billing_records: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          description: string
          id: string
          method: string
          paid_on: string | null
          period: string
          reference: string
          status: string
          tax: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          description?: string
          id?: string
          method?: string
          paid_on?: string | null
          period: string
          reference?: string
          status?: string
          tax?: number
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          description?: string
          id?: string
          method?: string
          paid_on?: string | null
          period?: string
          reference?: string
          status?: string
          tax?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_records_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_blocks: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          reason: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          reason?: string
          starts_at: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          reason?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_blocks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_settings: {
        Row: {
          buffer_minutes: number
          business_id: string
          capacity_mode: string
          days_ahead: number
          deposit_note: string
          enabled: boolean
          max_guests_per_booking: number
          note: string
          open_hours: NonNullable<Json>
          require_confirmation: boolean
          services: NonNullable<Json>
          slot_capacity: NonNullable<Json>
          slot_minutes: number
          updated_at: string
          venue_capacity: number | null
        }
        ComputedFields: never
        Insert: {
          buffer_minutes?: number
          business_id: string
          capacity_mode?: string
          days_ahead?: number
          deposit_note?: string
          enabled?: boolean
          max_guests_per_booking?: number
          note?: string
          open_hours?: NonNullable<Json>
          require_confirmation?: boolean
          services?: NonNullable<Json>
          slot_capacity?: NonNullable<Json>
          slot_minutes?: number
          updated_at?: string
          venue_capacity?: number | null
        }
        Update: {
          buffer_minutes?: number
          business_id?: string
          capacity_mode?: string
          days_ahead?: number
          deposit_note?: string
          enabled?: boolean
          max_guests_per_booking?: number
          note?: string
          open_hours?: NonNullable<Json>
          require_confirmation?: boolean
          services?: NonNullable<Json>
          slot_capacity?: NonNullable<Json>
          slot_minutes?: number
          updated_at?: string
          venue_capacity?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_special_days: {
        Row: {
          business_id: string
          capacity: number | null
          close_time: string | null
          closed: boolean
          day: string
          id: string
          note: string
          open_time: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          capacity?: number | null
          close_time?: string | null
          closed?: boolean
          day: string
          id?: string
          note?: string
          open_time?: string | null
        }
        Update: {
          business_id?: string
          capacity?: number | null
          close_time?: string | null
          closed?: boolean
          day?: string
          id?: string
          note?: string
          open_time?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_special_days_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      branches: {
        Row: {
          address: string
          archived_at: string | null
          business_id: string
          city: string
          collect_reviews: boolean
          country: string
          coverage: NonNullable<Json>
          created_at: string
          custom_type: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          deletion_reference_id: string | null
          description: string
          display_name: string
          district: string
          email: string
          geofence_m: number
          google_place_id: string
          id: string
          is_active: boolean
          is_default: boolean
          latitude: number | null
          locality: string
          location_type: string
          longitude: number | null
          maps_link: string
          name: string
          opening_hours: string
          parent_id: string | null
          phone: string
          pin_code: string
          position: number
          recovery_until: string | null
          show_on_review_page: boolean
          social: NonNullable<Json>
          state: string
          updated_at: string
          valid_from: string | null
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string
          archived_at?: string | null
          business_id: string
          city?: string
          collect_reviews?: boolean
          country?: string
          coverage?: NonNullable<Json>
          created_at?: string
          custom_type?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          description?: string
          display_name?: string
          district?: string
          email?: string
          geofence_m?: number
          google_place_id?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          latitude?: number | null
          locality?: string
          location_type?: string
          longitude?: number | null
          maps_link?: string
          name: string
          opening_hours?: string
          parent_id?: string | null
          phone?: string
          pin_code?: string
          position?: number
          recovery_until?: string | null
          show_on_review_page?: boolean
          social?: NonNullable<Json>
          state?: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
        }
        Update: {
          address?: string
          archived_at?: string | null
          business_id?: string
          city?: string
          collect_reviews?: boolean
          country?: string
          coverage?: NonNullable<Json>
          created_at?: string
          custom_type?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          description?: string
          display_name?: string
          district?: string
          email?: string
          geofence_m?: number
          google_place_id?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          latitude?: number | null
          locality?: string
          location_type?: string
          longitude?: number | null
          maps_link?: string
          name?: string
          opening_hours?: string
          parent_id?: string | null
          phone?: string
          pin_code?: string
          position?: number
          recovery_until?: string | null
          show_on_review_page?: boolean
          social?: NonNullable<Json>
          state?: string
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "branches_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branches_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_campaigns: {
        Row: {
          active: boolean
          code: string
          created_at: string
          cta: string
          destination: string
          id: string
          label: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          cta?: string
          destination?: string
          id?: string
          label: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          cta?: string
          destination?: string
          id?: string
          label?: string
        }
        Relationships: []
      }
      brand_enquiries: {
        Row: {
          business_name: string
          campaign: string
          consent: boolean
          created_at: string
          email: string
          id: string
          interest: string
          message: string
          name: string
          phone: string
          status: string
        }
        ComputedFields: never
        Insert: {
          business_name?: string
          campaign?: string
          consent?: boolean
          created_at?: string
          email?: string
          id?: string
          interest?: string
          message?: string
          name: string
          phone: string
          status?: string
        }
        Update: {
          business_name?: string
          campaign?: string
          consent?: boolean
          created_at?: string
          email?: string
          id?: string
          interest?: string
          message?: string
          name?: string
          phone?: string
          status?: string
        }
        Relationships: []
      }
      brand_events: {
        Row: {
          campaign: string
          created_at: string
          id: number
          kind: string
          page: string
        }
        ComputedFields: never
        Insert: {
          campaign?: string
          created_at?: string
          id?: never
          kind: string
          page?: string
        }
        Update: {
          campaign?: string
          created_at?: string
          id?: never
          kind?: string
          page?: string
        }
        Relationships: []
      }
      brand_settings: {
        Row: {
          announcement: string
          announcement_enabled: boolean
          brand_email: string
          brand_name: string
          call_target: string
          cta_attribution: string
          cta_placement: string
          cta_show_desktop: boolean
          cta_show_mobile: boolean
          cta_style: string
          cta_text: string
          cta_version: number
          footer_headline: string
          footer_text: string
          id: number
          primary_enabled: boolean
          primary_phone: string
          qr_branding_enabled: boolean
          secondary_enabled: boolean
          secondary_phone: string
          show_on_customer_pages: boolean
          tagline: string
          updated_at: string
          website_url: string
          whatsapp_enabled: boolean
          whatsapp_message: string
          whatsapp_target: string
        }
        ComputedFields: never
        Insert: {
          announcement?: string
          announcement_enabled?: boolean
          brand_email?: string
          brand_name?: string
          call_target?: string
          cta_attribution?: string
          cta_placement?: string
          cta_show_desktop?: boolean
          cta_show_mobile?: boolean
          cta_style?: string
          cta_text?: string
          cta_version?: number
          footer_headline?: string
          footer_text?: string
          id?: number
          primary_enabled?: boolean
          primary_phone?: string
          qr_branding_enabled?: boolean
          secondary_enabled?: boolean
          secondary_phone?: string
          show_on_customer_pages?: boolean
          tagline?: string
          updated_at?: string
          website_url?: string
          whatsapp_enabled?: boolean
          whatsapp_message?: string
          whatsapp_target?: string
        }
        Update: {
          announcement?: string
          announcement_enabled?: boolean
          brand_email?: string
          brand_name?: string
          call_target?: string
          cta_attribution?: string
          cta_placement?: string
          cta_show_desktop?: boolean
          cta_show_mobile?: boolean
          cta_style?: string
          cta_text?: string
          cta_version?: number
          footer_headline?: string
          footer_text?: string
          id?: number
          primary_enabled?: boolean
          primary_phone?: string
          qr_branding_enabled?: boolean
          secondary_enabled?: boolean
          secondary_phone?: string
          show_on_customer_pages?: boolean
          tagline?: string
          updated_at?: string
          website_url?: string
          whatsapp_enabled?: boolean
          whatsapp_message?: string
          whatsapp_target?: string
        }
        Relationships: []
      }
      budgets: {
        Row: {
          amount: number
          branch_id: string | null
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          id: string
          month: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          branch_id?: string | null
          business_id: string
          category: string
          created_at?: string
          created_by?: string | null
          id?: string
          month: string
          updated_at?: string
        }
        Update: {
          amount?: number
          branch_id?: string | null
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          month?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "budgets_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "budgets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_attempts: {
        Row: {
          action: string
          at: string
          id: number
          visitor: string
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          id?: number
          visitor: string
        }
        Update: {
          action?: string
          at?: string
          id?: number
          visitor?: string
        }
        Relationships: []
      }
      bulk_qr_batches: {
        Row: {
          archived_at: string | null
          campaign_id: string
          created_at: string
          created_by: string
          deleted_at: string | null
          id: string
          name: string
          notes: string
          quantity: number
          revoke_reason: string
          revoked_at: string | null
          revoked_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          campaign_id: string
          created_at?: string
          created_by: string
          deleted_at?: string | null
          id?: string
          name: string
          notes?: string
          quantity: number
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          archived_at?: string | null
          campaign_id?: string
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          id?: string
          name?: string
          notes?: string
          quantity?: number
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_qr_batches_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_campaigns: {
        Row: {
          archived_at: string | null
          assigned_to: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          description: string
          expires_at: string | null
          id: string
          name: string
          notes: string
          revoke_reason: string
          revoked_at: string | null
          revoked_by: string | null
          source: string
          status: string
          templates: NonNullable<Json>
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          assigned_to?: string | null
          created_at?: string
          created_by: string
          deleted_at?: string | null
          description?: string
          expires_at?: string | null
          id?: string
          name: string
          notes?: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          source?: string
          status?: string
          templates?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          assigned_to?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          description?: string
          expires_at?: string | null
          id?: string
          name?: string
          notes?: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          source?: string
          status?: string
          templates?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      bulk_qr_contacts: {
        Row: {
          business_name: string
          city: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string
          id: string
          mobile: string
          name: string
          notes: string
          opted_out: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_name?: string
          city?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string
          id?: string
          mobile?: string
          name?: string
          notes?: string
          opted_out?: boolean
          updated_at?: string
        }
        Update: {
          business_name?: string
          city?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string
          id?: string
          mobile?: string
          name?: string
          notes?: string
          opted_out?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      bulk_qr_events: {
        Row: {
          actor_id: string | null
          channel: string
          created_at: string
          details: NonNullable<Json>
          event: string
          id: number
          qr_id: string
          visitor_hash: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          channel?: string
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: never
          qr_id: string
          visitor_hash?: string | null
        }
        Update: {
          actor_id?: string | null
          channel?: string
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: never
          qr_id?: string
          visitor_hash?: string | null
        }
        Relationships: []
      }
      bulk_qr_inventory: {
        Row: {
          activated_at: string | null
          batch_id: string
          business_id: string | null
          claimed_at: string | null
          created_at: string
          deleted_at: string | null
          destination: string
          draft: NonNullable<Json>
          draft_owner: string | null
          draft_until: string | null
          google_url: string
          id: string
          owner_id: string | null
          product: string | null
          qr_id: string
          revoke_reason: string
          revoked_at: string | null
          revoked_by: string | null
          status: string
          status_before_revoke: string | null
          token_ciphertext: string
          token_hash: string
          token_iv: string
          token_reissued_at: string | null
          trial_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          batch_id: string
          business_id?: string | null
          claimed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          destination?: string
          draft?: NonNullable<Json>
          draft_owner?: string | null
          draft_until?: string | null
          google_url?: string
          id?: string
          owner_id?: string | null
          product?: string | null
          qr_id: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          status_before_revoke?: string | null
          token_ciphertext: string
          token_hash: string
          token_iv: string
          token_reissued_at?: string | null
          trial_started_at?: string | null
        }
        Update: {
          activated_at?: string | null
          batch_id?: string
          business_id?: string | null
          claimed_at?: string | null
          created_at?: string
          deleted_at?: string | null
          destination?: string
          draft?: NonNullable<Json>
          draft_owner?: string | null
          draft_until?: string | null
          google_url?: string
          id?: string
          owner_id?: string | null
          product?: string | null
          qr_id?: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          status_before_revoke?: string | null
          token_ciphertext?: string
          token_hash?: string
          token_iv?: string
          token_reissued_at?: string | null
          trial_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_qr_inventory_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_lead_activity: {
        Row: {
          actor_id: string | null
          body: string
          created_at: string
          id: number
          kind: string
          lead_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body?: string
          created_at?: string
          id?: never
          kind: string
          lead_id: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          created_at?: string
          id?: never
          kind?: string
          lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_qr_lead_activity_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_leads: {
        Row: {
          activated_at: string | null
          address: string
          archived_at: string | null
          assigned_to: string | null
          batch_id: string | null
          business_id: string | null
          campaign_id: string | null
          category: string
          channel: string
          city: string
          consent: boolean
          created_at: string
          district: string
          email: string
          enquiry_notes: string
          follow_status: string
          follow_up_at: string | null
          google_url: string
          id: string
          inventory_id: string | null
          lead_code: string
          locality: string
          mobile: string
          name: string
          owner: string
          paid_at: string | null
          possible_duplicate: boolean
          product: string
          registered_at: string | null
          source: string
          stage: string
          state: string
          updated_at: string
          website: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          address?: string
          archived_at?: string | null
          assigned_to?: string | null
          batch_id?: string | null
          business_id?: string | null
          campaign_id?: string | null
          category?: string
          channel?: string
          city?: string
          consent?: boolean
          created_at?: string
          district?: string
          email?: string
          enquiry_notes?: string
          follow_status?: string
          follow_up_at?: string | null
          google_url?: string
          id?: string
          inventory_id?: string | null
          lead_code?: string
          locality?: string
          mobile: string
          name?: string
          owner?: string
          paid_at?: string | null
          possible_duplicate?: boolean
          product?: string
          registered_at?: string | null
          source?: string
          stage?: string
          state?: string
          updated_at?: string
          website?: string
          whatsapp?: string
        }
        Update: {
          activated_at?: string | null
          address?: string
          archived_at?: string | null
          assigned_to?: string | null
          batch_id?: string | null
          business_id?: string | null
          campaign_id?: string | null
          category?: string
          channel?: string
          city?: string
          consent?: boolean
          created_at?: string
          district?: string
          email?: string
          enquiry_notes?: string
          follow_status?: string
          follow_up_at?: string | null
          google_url?: string
          id?: string
          inventory_id?: string | null
          lead_code?: string
          locality?: string
          mobile?: string
          name?: string
          owner?: string
          paid_at?: string | null
          possible_duplicate?: boolean
          product?: string
          registered_at?: string | null
          source?: string
          stage?: string
          state?: string
          updated_at?: string
          website?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_qr_leads_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_qr_leads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_qr_leads_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_manage_links: {
        Row: {
          actor_id: string | null
          created_at: string
          expires_at: string
          id: string
          inventory_id: string
          last_used_at: string | null
          origin: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          expires_at: string
          id?: string
          inventory_id: string
          last_used_at?: string | null
          origin: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          inventory_id?: string
          last_used_at?: string | null
          origin?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: []
      }
      bulk_qr_recipients: {
        Row: {
          archived_at: string | null
          assigned_to: string | null
          campaign_id: string | null
          channel: string
          contact: string
          contact_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string
          failure_reason: string
          id: string
          last_sent_at: string | null
          message: string
          name: string
          notes: string
          paused_at: string | null
          qr_id: string
          recalled_at: string | null
          send_count: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          assigned_to?: string | null
          campaign_id?: string | null
          channel?: string
          contact?: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string
          failure_reason?: string
          id?: string
          last_sent_at?: string | null
          message?: string
          name?: string
          notes?: string
          paused_at?: string | null
          qr_id: string
          recalled_at?: string | null
          send_count?: number
          status?: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          assigned_to?: string | null
          campaign_id?: string | null
          channel?: string
          contact?: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string
          failure_reason?: string
          id?: string
          last_sent_at?: string | null
          message?: string
          name?: string
          notes?: string
          paused_at?: string | null
          qr_id?: string
          recalled_at?: string | null
          send_count?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_qr_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_qr_recipients_qr_id_fkey"
            columns: ["qr_id"]
            isOneToOne: false
            referencedRelation: "bulk_qr_inventory"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_qr_requests: {
        Row: {
          business_id: string
          created_at: string
          created_by: string
          id: string
          inventory_id: string
          kind: string
          note: string
          quantity: number
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by: string
          id?: string
          inventory_id: string
          kind: string
          note?: string
          quantity?: number
          status?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string
          id?: string
          inventory_id?: string
          kind?: string
          note?: string
          quantity?: number
          status?: string
        }
        Relationships: []
      }
      bulk_qr_settings: {
        Row: {
          attribution: string
          brand_name: string
          cta: string
          id: number
          logo_url: string
          manage_days: number
          phone: string
          resume_days: number
          trial_days: number
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          attribution?: string
          brand_name?: string
          cta?: string
          id?: number
          logo_url?: string
          manage_days?: number
          phone?: string
          resume_days?: number
          trial_days?: number
          updated_at?: string
          version?: number
        }
        Update: {
          attribution?: string
          brand_name?: string
          cta?: string
          id?: number
          logo_url?: string
          manage_days?: number
          phone?: string
          resume_days?: number
          trial_days?: number
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      business_addons: {
        Row: {
          active: boolean
          addon_id: string
          business_id: string
          created_at: string
          id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          addon_id: string
          business_id: string
          created_at?: string
          id?: string
          quantity?: number
        }
        Update: {
          active?: boolean
          addon_id?: string
          business_id?: string
          created_at?: string
          id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_addons_addon_id_fkey"
            columns: ["addon_id"]
            isOneToOne: false
            referencedRelation: "plan_addons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_addons_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_access: {
        Row: {
          ai_enabled: boolean
          allow_byok: boolean
          allow_custom_gateway: boolean
          allow_platform: boolean
          allowed_capabilities: string[]
          allowed_features: string[]
          allowed_model_ids: string[]
          allowed_provider_ids: string[]
          business_id: string
          daily_request_quota: number | null
          default_model: string
          default_provider: string | null
          fallback_model: string
          fallback_provider: string | null
          hub_permissions: string[]
          hybrid_order: string | null
          key_strategy: string
          monthly_budget_usd: number | null
          monthly_request_quota: number | null
          platform_approval_expires_at: string | null
          platform_approved_at: string | null
          platform_approved_by: string | null
          preferred_mode: string | null
          rate_per_minute: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ai_enabled?: boolean
          allow_byok?: boolean
          allow_custom_gateway?: boolean
          allow_platform?: boolean
          allowed_capabilities?: string[]
          allowed_features?: string[]
          allowed_model_ids?: string[]
          allowed_provider_ids?: string[]
          business_id: string
          daily_request_quota?: number | null
          default_model?: string
          default_provider?: string | null
          fallback_model?: string
          fallback_provider?: string | null
          hub_permissions?: string[]
          hybrid_order?: string | null
          key_strategy?: string
          monthly_budget_usd?: number | null
          monthly_request_quota?: number | null
          platform_approval_expires_at?: string | null
          platform_approved_at?: string | null
          platform_approved_by?: string | null
          preferred_mode?: string | null
          rate_per_minute?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ai_enabled?: boolean
          allow_byok?: boolean
          allow_custom_gateway?: boolean
          allow_platform?: boolean
          allowed_capabilities?: string[]
          allowed_features?: string[]
          allowed_model_ids?: string[]
          allowed_provider_ids?: string[]
          business_id?: string
          daily_request_quota?: number | null
          default_model?: string
          default_provider?: string | null
          fallback_model?: string
          fallback_provider?: string | null
          hub_permissions?: string[]
          hybrid_order?: string | null
          key_strategy?: string
          monthly_budget_usd?: number | null
          monthly_request_quota?: number | null
          platform_approval_expires_at?: string | null
          platform_approved_at?: string | null
          platform_approved_by?: string | null
          preferred_mode?: string | null
          rate_per_minute?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_access_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_ai_access_default_provider_fkey"
            columns: ["default_provider"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_ai_access_fallback_provider_fkey"
            columns: ["fallback_provider"]
            isOneToOne: false
            referencedRelation: "ai_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_branch_settings: {
        Row: {
          branch_id: string
          business_id: string
          key_strategy: string | null
          routes: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id: string
          business_id: string
          key_strategy?: string | null
          routes?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          branch_id?: string
          business_id?: string
          key_strategy?: string | null
          routes?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_branch_settings_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: true
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_ai_branch_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_task_settings: {
        Row: {
          business_context: string
          business_id: string
          enabled: boolean
          feature: string
          id: string
          instructions: string
          language: string
          max_tokens: number | null
          output_format: string
          temperature: number | null
          tone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_context?: string
          business_id: string
          enabled?: boolean
          feature: string
          id?: string
          instructions?: string
          language?: string
          max_tokens?: number | null
          output_format?: string
          temperature?: number | null
          tone?: string
          updated_at?: string
        }
        Update: {
          business_context?: string
          business_id?: string
          enabled?: boolean
          feature?: string
          id?: string
          instructions?: string
          language?: string
          max_tokens?: number | null
          output_format?: string
          temperature?: number | null
          tone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_task_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_api_keys: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          key_hash: string
          label: string
          last_used_at: string | null
          prefix: string
          revoked_at: string | null
          scopes: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          key_hash: string
          label: string
          last_used_at?: string | null
          prefix: string
          revoked_at?: string | null
          scopes?: string[]
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          key_hash?: string
          label?: string
          last_used_at?: string | null
          prefix?: string
          revoked_at?: string | null
          scopes?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_api_keys_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_custom_links: {
        Row: {
          business_id: string
          created_at: string
          custom_type: string
          display_order: number
          icon: string
          id: string
          is_active: boolean
          is_public: boolean
          link_type: string
          open_in_new_tab: boolean
          title: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          custom_type?: string
          display_order?: number
          icon?: string
          id?: string
          is_active?: boolean
          is_public?: boolean
          link_type?: string
          open_in_new_tab?: boolean
          title: string
          updated_at?: string
          url: string
        }
        Update: {
          business_id?: string
          created_at?: string
          custom_type?: string
          display_order?: number
          icon?: string
          id?: string
          is_active?: boolean
          is_public?: boolean
          link_type?: string
          open_in_new_tab?: boolean
          title?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_custom_links_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_group_members: {
        Row: {
          access_level: string
          business_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          department_id: string | null
          group_id: string
          region: string
          requested_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          access_level?: string
          business_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          department_id?: string | null
          group_id: string
          region?: string
          requested_by?: string | null
          status?: string
        }
        Update: {
          access_level?: string
          business_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          department_id?: string | null
          group_id?: string
          region?: string
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_group_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_group_members_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "organization_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      business_groups: {
        Row: {
          archived_at: string | null
          brand_color: string
          brand_rules: string
          contact_email: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          deletion_reference_id: string | null
          deletion_type: string | null
          id: string
          kind: string
          logo_url: string
          name: string
          owner_user_id: string
          phone: string
          plan_id: string | null
          public_id: string
          recovery_until: string | null
          status: string
          status_before_delete: string | null
          updated_at: string
          white_label_name: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          brand_color?: string
          brand_rules?: string
          contact_email?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          deletion_type?: string | null
          id?: string
          kind?: string
          logo_url?: string
          name: string
          owner_user_id?: string
          phone?: string
          plan_id?: string | null
          public_id: string
          recovery_until?: string | null
          status?: string
          status_before_delete?: string | null
          updated_at?: string
          white_label_name?: string
        }
        Update: {
          archived_at?: string | null
          brand_color?: string
          brand_rules?: string
          contact_email?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          deletion_type?: string | null
          id?: string
          kind?: string
          logo_url?: string
          name?: string
          owner_user_id?: string
          phone?: string
          plan_id?: string | null
          public_id?: string
          recovery_until?: string | null
          status?: string
          status_before_delete?: string | null
          updated_at?: string
          white_label_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_groups_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      business_loyalty_retention: {
        Row: {
          balance_at_close: NonNullable<Json>
          business_bid: string | null
          business_id: string
          business_name: string
          closed_at: string
          closed_by: string
          closeout_id: string
          customer_snapshot: Json | null
          history: NonNullable<Json>
          id: string
          item_code: string | null
          item_id: string
          item_type: string
          program_id: string | null
          program_snapshot: Json | null
          reason: string
          record: NonNullable<Json>
          wallet_passes: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          balance_at_close?: NonNullable<Json>
          business_bid?: string | null
          business_id: string
          business_name?: string
          closed_at?: string
          closed_by: string
          closeout_id: string
          customer_snapshot?: Json | null
          history?: NonNullable<Json>
          id?: string
          item_code?: string | null
          item_id: string
          item_type: string
          program_id?: string | null
          program_snapshot?: Json | null
          reason: string
          record: NonNullable<Json>
          wallet_passes?: NonNullable<Json>
        }
        Update: {
          balance_at_close?: NonNullable<Json>
          business_bid?: string | null
          business_id?: string
          business_name?: string
          closed_at?: string
          closed_by?: string
          closeout_id?: string
          customer_snapshot?: Json | null
          history?: NonNullable<Json>
          id?: string
          item_code?: string | null
          item_id?: string
          item_type?: string
          program_id?: string | null
          program_snapshot?: Json | null
          reason?: string
          record?: NonNullable<Json>
          wallet_passes?: NonNullable<Json>
        }
        Relationships: []
      }
      business_marketing_plans: {
        Row: {
          assigned_by: string | null
          business_id: string
          created_at: string
          custom_price: number | null
          expires_at: string | null
          id: string
          marketing_plan_id: string
          notes: string
          started_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          business_id: string
          created_at?: string
          custom_price?: number | null
          expires_at?: string | null
          id?: string
          marketing_plan_id: string
          notes?: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_by?: string | null
          business_id?: string
          created_at?: string
          custom_price?: number | null
          expires_at?: string | null
          id?: string
          marketing_plan_id?: string
          notes?: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_marketing_plans_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_marketing_plans_marketing_plan_id_fkey"
            columns: ["marketing_plan_id"]
            isOneToOne: false
            referencedRelation: "marketing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      business_members: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          id: string
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          id?: string
          role?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          id?: string
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_members_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_oauth_sessions: {
        Row: {
          app_id: string
          app_updated_at: string
          business_id: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          provider: string
          state_hash: string
          user_id: string
          verifier_ciphertext: string
          verifier_iv: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          app_updated_at: string
          business_id: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          provider: string
          state_hash: string
          user_id: string
          verifier_ciphertext: string
          verifier_iv: string
        }
        Update: {
          app_id?: string
          app_updated_at?: string
          business_id?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          provider?: string
          state_hash?: string
          user_id?: string
          verifier_ciphertext?: string
          verifier_iv?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_oauth_sessions_app_id_fkey"
            columns: ["app_id"]
            isOneToOne: false
            referencedRelation: "integration_credentials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_oauth_sessions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_overrides: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          enabled: boolean | null
          expires_at: string | null
          id: string
          key: string
          kind: string
          mode: string | null
          reason: string
          unlimited: boolean
          value_int: number | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          enabled?: boolean | null
          expires_at?: string | null
          id?: string
          key: string
          kind: string
          mode?: string | null
          reason?: string
          unlimited?: boolean
          value_int?: number | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          enabled?: boolean | null
          expires_at?: string | null
          id?: string
          key?: string
          kind?: string
          mode?: string | null
          reason?: string
          unlimited?: boolean
          value_int?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "business_overrides_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_owners: {
        Row: {
          business_id: string
          created_at: string
          email: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          email: string
        }
        Update: {
          business_id?: string
          created_at?: string
          email?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_owners_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_plans: {
        Row: {
          billing_interval: string
          business_id: string
          custom_price: number | null
          expires_at: string | null
          notes: string
          plan_id: string
          started_at: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string
          business_id: string
          custom_price?: number | null
          expires_at?: string | null
          notes?: string
          plan_id: string
          started_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          billing_interval?: string
          business_id?: string
          custom_price?: number | null
          expires_at?: string | null
          notes?: string
          plan_id?: string
          started_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_plans_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_plans_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      business_review_settings: {
        Row: {
          allow_length_choice: boolean
          allow_mixed: boolean
          allow_tone_choice: boolean
          allowed_languages: string[]
          angles: string[]
          brand_voice: string
          business_id: string
          custom_instructions: string
          default_language: string
          default_length: string
          default_tone: string
          response_instructions: string
          response_signature: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_length_choice?: boolean
          allow_mixed?: boolean
          allow_tone_choice?: boolean
          allowed_languages?: string[]
          angles?: string[]
          brand_voice?: string
          business_id: string
          custom_instructions?: string
          default_language?: string
          default_length?: string
          default_tone?: string
          response_instructions?: string
          response_signature?: string
          updated_at?: string
        }
        Update: {
          allow_length_choice?: boolean
          allow_mixed?: boolean
          allow_tone_choice?: boolean
          allowed_languages?: string[]
          angles?: string[]
          brand_voice?: string
          business_id?: string
          custom_instructions?: string
          default_language?: string
          default_length?: string
          default_tone?: string
          response_instructions?: string
          response_signature?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_review_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_roles: {
        Row: {
          approval_limit: number | null
          business_id: string
          created_at: string
          description: string
          id: string
          is_active: boolean
          name: string
          permissions: string[]
          preset_key: string | null
          scope: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approval_limit?: number | null
          business_id: string
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name: string
          permissions?: string[]
          preset_key?: string | null
          scope?: string
          updated_at?: string
        }
        Update: {
          approval_limit?: number | null
          business_id?: string
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name?: string
          permissions?: string[]
          preset_key?: string | null
          scope?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_roles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_services: {
        Row: {
          business_id: string
          created_at: string
          department_id: string | null
          description: string
          emoji: string
          id: string
          name: string
          position: number
          service_category: string
          service_type: string
          sub_services: string[]
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          department_id?: string | null
          description?: string
          emoji?: string
          id?: string
          name: string
          position?: number
          service_category?: string
          service_type?: string
          sub_services?: string[]
        }
        Update: {
          business_id?: string
          created_at?: string
          department_id?: string | null
          description?: string
          emoji?: string
          id?: string
          name?: string
          position?: number
          service_category?: string
          service_type?: string
          sub_services?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "business_services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_services_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      business_team: {
        Row: {
          business_id: string
          created_at: string
          gender: string
          id: string
          name: string
          position: number
          role: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          gender?: string
          id?: string
          name: string
          position?: number
          role?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          gender?: string
          id?: string
          name?: string
          position?: number
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_team_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_themes: {
        Row: {
          business_id: string
          mode: string
          palette: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          mode?: string
          palette?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_id?: string
          mode?: string
          palette?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_themes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          account_status: string
          address: string
          ai_onboarding: string
          archived_at: string | null
          bid: string
          business_email: string
          business_models: string[]
          business_type: string
          city: string
          country: string
          created_at: string
          custom_business_type_name: string
          custom_subcategory: string
          default_social: string
          delete_reason: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reference_id: string | null
          deletion_type: string | null
          demo_end_date: string | null
          description: string
          district: string | null
          facebook: string
          google_place_id: string
          gstin: string
          id: string
          industry_category: string | null
          industry_item: string | null
          industry_subcategory: string | null
          instagram: string
          is_gender_specific: boolean
          latitude: number | null
          linkedin: string
          location: string
          logo_url: string
          longitude: number | null
          manual_review_url: string
          maps_direction_link: string
          name: string
          operating_structures: string[]
          owner_gender: string
          owner_name: string
          paid_until: string | null
          phone: string
          phone2: string
          phone3: string
          postal_code: string
          qr_message: string
          recovery_until: string | null
          review_location_other: boolean
          setup_completed: boolean
          state: string
          status_before_delete: string | null
          subscription_status: Database["public"]["Enums"]["subscription_status"]
          suggest_edit_enabled: boolean
          timezone: string
          tool_overrides: NonNullable<Json>
          twitter: string
          updated_at: string
          vouchers_enabled: boolean
          website: string
          whatsapp: string
          youtube: string
        }
        ComputedFields: never
        Insert: {
          account_status?: string
          address?: string
          ai_onboarding?: string
          archived_at?: string | null
          bid?: string
          business_email?: string
          business_models?: string[]
          business_type?: string
          city?: string
          country?: string
          created_at?: string
          custom_business_type_name?: string
          custom_subcategory?: string
          default_social?: string
          delete_reason?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reference_id?: string | null
          deletion_type?: string | null
          demo_end_date?: string | null
          description?: string
          district?: string | null
          facebook?: string
          google_place_id?: string
          gstin?: string
          id: string
          industry_category?: string | null
          industry_item?: string | null
          industry_subcategory?: string | null
          instagram?: string
          is_gender_specific?: boolean
          latitude?: number | null
          linkedin?: string
          location?: string
          logo_url?: string
          longitude?: number | null
          manual_review_url?: string
          maps_direction_link?: string
          name?: string
          operating_structures?: string[]
          owner_gender?: string
          owner_name?: string
          paid_until?: string | null
          phone?: string
          phone2?: string
          phone3?: string
          postal_code?: string
          qr_message?: string
          recovery_until?: string | null
          review_location_other?: boolean
          setup_completed?: boolean
          state?: string
          status_before_delete?: string | null
          subscription_status?: Database["public"]["Enums"]["subscription_status"]
          suggest_edit_enabled?: boolean
          timezone?: string
          tool_overrides?: NonNullable<Json>
          twitter?: string
          updated_at?: string
          vouchers_enabled?: boolean
          website?: string
          whatsapp?: string
          youtube?: string
        }
        Update: {
          account_status?: string
          address?: string
          ai_onboarding?: string
          archived_at?: string | null
          bid?: string
          business_email?: string
          business_models?: string[]
          business_type?: string
          city?: string
          country?: string
          created_at?: string
          custom_business_type_name?: string
          custom_subcategory?: string
          default_social?: string
          delete_reason?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reference_id?: string | null
          deletion_type?: string | null
          demo_end_date?: string | null
          description?: string
          district?: string | null
          facebook?: string
          google_place_id?: string
          gstin?: string
          id?: string
          industry_category?: string | null
          industry_item?: string | null
          industry_subcategory?: string | null
          instagram?: string
          is_gender_specific?: boolean
          latitude?: number | null
          linkedin?: string
          location?: string
          logo_url?: string
          longitude?: number | null
          manual_review_url?: string
          maps_direction_link?: string
          name?: string
          operating_structures?: string[]
          owner_gender?: string
          owner_name?: string
          paid_until?: string | null
          phone?: string
          phone2?: string
          phone3?: string
          postal_code?: string
          qr_message?: string
          recovery_until?: string | null
          review_location_other?: boolean
          setup_completed?: boolean
          state?: string
          status_before_delete?: string | null
          subscription_status?: Database["public"]["Enums"]["subscription_status"]
          suggest_edit_enabled?: boolean
          timezone?: string
          tool_overrides?: NonNullable<Json>
          twitter?: string
          updated_at?: string
          vouchers_enabled?: boolean
          website?: string
          whatsapp?: string
          youtube?: string
        }
        Relationships: []
      }
      catalog_items: {
        Row: {
          business_id: string
          category: string
          created_at: string
          description: string
          diet: string
          id: string
          is_available: boolean
          name: string
          position: number
          price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          category?: string
          created_at?: string
          description?: string
          diet?: string
          id?: string
          is_available?: boolean
          name: string
          position?: number
          price?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          category?: string
          created_at?: string
          description?: string
          diet?: string
          id?: string
          is_available?: boolean
          name?: string
          position?: number
          price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_items: {
        Row: {
          business_id: string
          created_at: string
          enabled: boolean
          id: string
          label: string
          position: number
          section: string
          service_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          enabled?: boolean
          id?: string
          label: string
          position?: number
          section?: string
          service_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          enabled?: boolean
          id?: string
          label?: string
          position?: number
          section?: string
          service_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "business_services"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_templates: {
        Row: {
          business_type: string
          created_at: string
          enabled: boolean
          id: string
          label: string
          position: number
          section: string
        }
        ComputedFields: never
        Insert: {
          business_type: string
          created_at?: string
          enabled?: boolean
          id?: string
          label: string
          position?: number
          section?: string
        }
        Update: {
          business_type?: string
          created_at?: string
          enabled?: boolean
          id?: string
          label?: string
          position?: number
          section?: string
        }
        Relationships: []
      }
      client_approvals: {
        Row: {
          business_id: string
          client_comment: string
          client_name: string
          content: string
          created_at: string
          created_by: string | null
          decided_at: string | null
          id: string
          kind: string
          link: string
          status: string
          title: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          client_comment?: string
          client_name?: string
          content?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          id?: string
          kind?: string
          link?: string
          status?: string
          title: string
          token?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          client_comment?: string
          client_name?: string
          content?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          id?: string
          kind?: string
          link?: string
          status?: string
          title?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_approvals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      competitors: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          maps_url: string
          name: string
          notes: string
          rating: number | null
          review_count: number | null
          strengths: string
          updated_at: string
          weaknesses: string
          website: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          maps_url?: string
          name: string
          notes?: string
          rating?: number | null
          review_count?: number | null
          strengths?: string
          updated_at?: string
          weaknesses?: string
          website?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          maps_url?: string
          name?: string
          notes?: string
          rating?: number | null
          review_count?: number | null
          strengths?: string
          updated_at?: string
          weaknesses?: string
          website?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitors_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_opt_outs: {
        Row: {
          business_id: string
          contact: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          contact: string
          created_at?: string
          id?: string
        }
        Update: {
          business_id?: string
          contact?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_opt_outs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      content_calendar: {
        Row: {
          business_id: string
          campaign_id: string | null
          caption: string
          channel: string
          created_at: string
          created_by: string | null
          id: string
          media_url: string
          posted_url: string
          scheduled_for: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          campaign_id?: string | null
          caption?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          id?: string
          media_url?: string
          posted_url?: string
          scheduled_for?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          campaign_id?: string | null
          caption?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          id?: string
          media_url?: string
          posted_url?: string
          scheduled_for?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_calendar_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_calendar_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "marketing_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      content_generations: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          input: NonNullable<Json>
          language: string
          output: string
          saved: boolean
          tone: string
          tool: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          input?: NonNullable<Json>
          language?: string
          output: string
          saved?: boolean
          tone?: string
          tool: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          input?: NonNullable<Json>
          language?: string
          output?: string
          saved?: boolean
          tone?: string
          tool?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_generations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      coupon_attempts: {
        Row: {
          business_id: string
          created_at: string
          id: number
          ok: boolean
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: never
          ok: boolean
          user_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: never
          ok?: boolean
          user_id?: string | null
        }
        Relationships: []
      }
      coupon_notice_log: {
        Row: {
          coupon_id: string
          created_at: string
          notice: string
        }
        ComputedFields: never
        Insert: {
          coupon_id: string
          created_at?: string
          notice: string
        }
        Update: {
          coupon_id?: string
          created_at?: string
          notice?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_notice_log_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
        ]
      }
      coupon_redemptions: {
        Row: {
          benefit: string
          business_id: string
          coupon_id: string
          created_at: string
          discount_paise: number
          id: string
          payment_id: string | null
          redeemed_by: string | null
          reversed_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          benefit: string
          business_id: string
          coupon_id: string
          created_at?: string
          discount_paise?: number
          id?: string
          payment_id?: string | null
          redeemed_by?: string | null
          reversed_at?: string | null
          status?: string
        }
        Update: {
          benefit?: string
          business_id?: string
          coupon_id?: string
          created_at?: string
          discount_paise?: number
          id?: string
          payment_id?: string | null
          redeemed_by?: string | null
          reversed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          affiliate_id: string | null
          batch_id: string | null
          benefit: string
          business_ids: string[]
          campaign_id: string | null
          code: string
          countries: string[]
          created_at: string
          created_by: string | null
          customer_scope: string
          description: string
          expires_at: string | null
          group_ids: string[]
          id: string
          intervals: number[]
          kind: string
          max_discount_paise: number | null
          min_purchase_paise: number
          org_types: string[]
          per_business_limit: number
          plan_ids: string[]
          recurring: boolean
          rules: Json | null
          stackable: boolean
          starts_at: string | null
          status: string
          total_limit: number | null
          used_count: number
          value: number
        }
        ComputedFields: never
        Insert: {
          affiliate_id?: string | null
          batch_id?: string | null
          benefit: string
          business_ids?: string[]
          campaign_id?: string | null
          code: string
          countries?: string[]
          created_at?: string
          created_by?: string | null
          customer_scope?: string
          description?: string
          expires_at?: string | null
          group_ids?: string[]
          id?: string
          intervals?: number[]
          kind?: string
          max_discount_paise?: number | null
          min_purchase_paise?: number
          org_types?: string[]
          per_business_limit?: number
          plan_ids?: string[]
          recurring?: boolean
          rules?: Json | null
          stackable?: boolean
          starts_at?: string | null
          status?: string
          total_limit?: number | null
          used_count?: number
          value: number
        }
        Update: {
          affiliate_id?: string | null
          batch_id?: string | null
          benefit?: string
          business_ids?: string[]
          campaign_id?: string | null
          code?: string
          countries?: string[]
          created_at?: string
          created_by?: string | null
          customer_scope?: string
          description?: string
          expires_at?: string | null
          group_ids?: string[]
          id?: string
          intervals?: number[]
          kind?: string
          max_discount_paise?: number | null
          min_purchase_paise?: number
          org_types?: string[]
          per_business_limit?: number
          plan_ids?: string[]
          recurring?: boolean
          rules?: Json | null
          stackable?: boolean
          starts_at?: string | null
          status?: string
          total_limit?: number | null
          used_count?: number
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "coupons_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupons_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "growth_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_activities: {
        Row: {
          assigned_staff_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          customer_id: string | null
          done_at: string | null
          due_at: string | null
          id: string
          kind: string
          lead_id: string | null
          outcome: string
          summary: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_staff_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          done_at?: string | null
          due_at?: string | null
          id?: string
          kind: string
          lead_id?: string | null
          outcome?: string
          summary?: string
          updated_at?: string
        }
        Update: {
          assigned_staff_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          done_at?: string | null
          due_at?: string | null
          id?: string
          kind?: string
          lead_id?: string | null
          outcome?: string
          summary?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_activities_assigned_staff_id_fkey"
            columns: ["assigned_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_ai_requests: {
        Row: {
          business_id: string
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_ai_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_counters: {
        Row: {
          business_id: string
          kind: string
          next_value: number
          year: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          kind: string
          next_value?: number
          year?: number
        }
        Update: {
          business_id?: string
          kind?: string
          next_value?: number
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "crm_counters_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_settings: {
        Row: {
          auto_assign: boolean
          business_id: string
          currency: string
          customer_delete_policy: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_assign?: boolean
          business_id: string
          currency?: string
          customer_delete_policy?: string | null
          updated_at?: string
        }
        Update: {
          auto_assign?: boolean
          business_id?: string
          currency?: string
          customer_delete_policy?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_fields: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          entity: string
          field_type: string
          id: string
          key: string
          label: string
          options: string[]
          position: number
          required: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          entity: string
          field_type?: string
          id?: string
          key: string
          label: string
          options?: string[]
          position?: number
          required?: boolean
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          entity?: string
          field_type?: string
          id?: string
          key?: string
          label?: string
          options?: string[]
          position?: number
          required?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_fields_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_pricing_deals: {
        Row: {
          billing_cycle: string
          business_id: string | null
          created_at: string
          created_by: string | null
          custom_price_paise: number
          discount_percent: number
          id: string
          max_uses: number
          notes: string
          organization_id: string | null
          plan_id: string | null
          status: string
          title: string
          used_count: number
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          billing_cycle?: string
          business_id?: string | null
          created_at?: string
          created_by?: string | null
          custom_price_paise: number
          discount_percent?: number
          id?: string
          max_uses?: number
          notes?: string
          organization_id?: string | null
          plan_id?: string | null
          status?: string
          title: string
          used_count?: number
          valid_until?: string | null
        }
        Update: {
          billing_cycle?: string
          business_id?: string | null
          created_at?: string
          created_by?: string | null
          custom_price_paise?: number
          discount_percent?: number
          id?: string
          max_uses?: number
          notes?: string
          organization_id?: string | null
          plan_id?: string | null
          status?: string
          title?: string
          used_count?: number
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custom_pricing_deals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_pricing_deals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_pricing_deals_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_orders: {
        Row: {
          address: string
          business_id: string
          created_at: string
          customer_name: string
          customer_phone: string
          id: string
          items: NonNullable<Json>
          mode: string
          note: string
          order_no: number
          source: string
          status: string
          subtotal: number
          table_id: string | null
          table_label: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          business_id: string
          created_at?: string
          customer_name?: string
          customer_phone?: string
          id?: string
          items?: NonNullable<Json>
          mode?: string
          note?: string
          order_no?: number
          source?: string
          status?: string
          subtotal?: number
          table_id?: string | null
          table_label?: string
          updated_at?: string
        }
        Update: {
          address?: string
          business_id?: string
          created_at?: string
          customer_name?: string
          customer_phone?: string
          id?: string
          items?: NonNullable<Json>
          mode?: string
          note?: string
          order_no?: number
          source?: string
          status?: string
          subtotal?: number
          table_id?: string | null
          table_label?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_orders_table_id_fkey"
            columns: ["table_id"]
            isOneToOne: false
            referencedRelation: "dining_tables"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_voucher_events: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string
          request_id: string | null
          reverses_event_id: string | null
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string
          request_id?: string | null
          reverses_event_id?: string | null
          voucher_id: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string
          request_id?: string | null
          reverses_event_id?: string | null
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_voucher_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_voucher_events_reverses_event_id_fkey"
            columns: ["reverses_event_id"]
            isOneToOne: false
            referencedRelation: "customer_voucher_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_voucher_events_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "customer_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_voucher_wallet_passes: {
        Row: {
          created_at: string
          id: string
          last_synced_at: string | null
          object_id: string
          platform: string
          status: string
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id: string
          platform?: string
          status?: string
          voucher_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id?: string
          platform?: string
          status?: string
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_voucher_wallet_passes_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "customer_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_voucher_wallet_queue: {
        Row: {
          attempts: number
          last_error: string | null
          next_attempt_at: string
          queued_at: string
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
          voucher_id: string
        }
        Update: {
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_voucher_wallet_queue_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: true
            referencedRelation: "customer_vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_vouchers: {
        Row: {
          business_id: string
          code: string
          customer_id: string | null
          discount_type: string | null
          expires_at: string | null
          id: string
          issued_at: string
          issued_by: string | null
          kind: string
          max_uses: number
          min_order: number
          name: string
          phone: string
          phone_key: string
          revoke_reason: string | null
          revoked_at: string | null
          reward: string
          status: string
          template_id: string | null
          terms: string
          title: string
          used_count: number
          valid_from: string | null
          value: number | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          customer_id?: string | null
          discount_type?: string | null
          expires_at?: string | null
          id?: string
          issued_at?: string
          issued_by?: string | null
          kind?: string
          max_uses?: number
          min_order?: number
          name: string
          phone: string
          phone_key: string
          revoke_reason?: string | null
          revoked_at?: string | null
          reward?: string
          status?: string
          template_id?: string | null
          terms?: string
          title: string
          used_count?: number
          valid_from?: string | null
          value?: number | null
        }
        Update: {
          business_id?: string
          code?: string
          customer_id?: string | null
          discount_type?: string | null
          expires_at?: string | null
          id?: string
          issued_at?: string
          issued_by?: string | null
          kind?: string
          max_uses?: number
          min_order?: number
          name?: string
          phone?: string
          phone_key?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          reward?: string
          status?: string
          template_id?: string | null
          terms?: string
          title?: string
          used_count?: number
          valid_from?: string | null
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_vouchers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_vouchers_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_vouchers_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string
          assigned_staff_id: string | null
          branch_id: string | null
          business_id: string
          category: string
          code: string
          company: string
          consent_email: boolean
          consent_sms: boolean
          consent_whatsapp: boolean
          created_at: string
          created_by: string | null
          custom: NonNullable<Json>
          email: string
          id: string
          name: string
          notes: string
          phone: string
          phone_key: string | null
          source: string
          status: string
          tags: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id: string
          category?: string
          code?: string
          company?: string
          consent_email?: boolean
          consent_sms?: boolean
          consent_whatsapp?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          email?: string
          id?: string
          name: string
          notes?: string
          phone?: string
          phone_key?: never
          source?: string
          status?: string
          tags?: string[]
          updated_at?: string
        }
        Update: {
          address?: string
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id?: string
          category?: string
          code?: string
          company?: string
          consent_email?: boolean
          consent_sms?: boolean
          consent_whatsapp?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          email?: string
          id?: string
          name?: string
          notes?: string
          phone?: string
          phone_key?: never
          source?: string
          status?: string
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_assigned_staff_id_fkey"
            columns: ["assigned_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      data_deletion_requests: {
        Row: {
          business_id: string
          completed_at: string | null
          completion_report: Json | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decided_by_email: string
          decision_note: string
          dependencies: NonNullable<Json>
          history: NonNullable<Json>
          id: string
          reason: string
          reference: string
          requested_by: string | null
          requested_by_email: string
          reviewer_scope: string
          status: string
          subject_id: string
          subject_label: string
          subject_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          completed_at?: string | null
          completion_report?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_email?: string
          decision_note?: string
          dependencies?: NonNullable<Json>
          history?: NonNullable<Json>
          id?: string
          reason: string
          reference: string
          requested_by?: string | null
          requested_by_email?: string
          reviewer_scope: string
          status?: string
          subject_id: string
          subject_label?: string
          subject_type: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          completed_at?: string | null
          completion_report?: Json | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_email?: string
          decision_note?: string
          dependencies?: NonNullable<Json>
          history?: NonNullable<Json>
          id?: string
          reason?: string
          reference?: string
          requested_by?: string | null
          requested_by_email?: string
          reviewer_scope?: string
          status?: string
          subject_id?: string
          subject_label?: string
          subject_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      deletion_audit_logs: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          entity_id: string
          entity_name: string
          entity_public_id: string | null
          entity_type: string
          id: string
          impact_summary: NonNullable<Json>
          previous_status: string | null
          reason: string
          reference_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          entity_id: string
          entity_name: string
          entity_public_id?: string | null
          entity_type: string
          id?: string
          impact_summary?: NonNullable<Json>
          previous_status?: string | null
          reason?: string
          reference_id?: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          entity_id?: string
          entity_name?: string
          entity_public_id?: string | null
          entity_type?: string
          id?: string
          impact_summary?: NonNullable<Json>
          previous_status?: string | null
          reason?: string
          reference_id?: string
        }
        Relationships: []
      }
      departments: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          description: string
          head_name: string
          id: string
          is_active: boolean
          name: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          description?: string
          head_name?: string
          id?: string
          is_active?: boolean
          name: string
          position?: number
          updated_at?: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          description?: string
          head_name?: string
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "departments_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      design_categories: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          default_dpi: number
          default_height: number
          default_unit: string
          default_width: number
          double_sided: boolean
          group_key: string
          is_digital: boolean
          key: string
          label: string
          sort: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          default_dpi?: number
          default_height: number
          default_unit?: string
          default_width: number
          double_sided?: boolean
          group_key?: string
          is_digital?: boolean
          key: string
          label: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          default_dpi?: number
          default_height?: number
          default_unit?: string
          default_width?: number
          double_sided?: boolean
          group_key?: string
          is_digital?: boolean
          key?: string
          label?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      design_palettes: {
        Row: {
          business_id: string
          colors: string[]
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          colors: string[]
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          colors?: string[]
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "design_palettes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      design_size_presets: {
        Row: {
          bleed_mm: number
          business_id: string | null
          created_at: string
          created_by: string | null
          design_category: string | null
          double_sided: boolean
          dpi: number
          height_mm: number
          height_value: number
          id: string
          name: string
          orientation: string
          safe_mm: number
          unit: string
          updated_at: string
          width_mm: number
          width_value: number
        }
        ComputedFields: never
        Insert: {
          bleed_mm?: number
          business_id?: string | null
          created_at?: string
          created_by?: string | null
          design_category?: string | null
          double_sided?: boolean
          dpi?: number
          height_mm: number
          height_value: number
          id?: string
          name: string
          orientation?: string
          safe_mm?: number
          unit?: string
          updated_at?: string
          width_mm: number
          width_value: number
        }
        Update: {
          bleed_mm?: number
          business_id?: string | null
          created_at?: string
          created_by?: string | null
          design_category?: string | null
          double_sided?: boolean
          dpi?: number
          height_mm?: number
          height_value?: number
          id?: string
          name?: string
          orientation?: string
          safe_mm?: number
          unit?: string
          updated_at?: string
          width_mm?: number
          width_value?: number
        }
        Relationships: [
          {
            foreignKeyName: "design_size_presets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      developer_shortcuts: {
        Row: {
          active: boolean
          category: string
          description: string
          field_type: string | null
          format_hint: string | null
          help_text: string | null
          id: string
          key: string
          label: string
          position: number
          provider_slug: string | null
          setup_docs_url: string | null
          updated_at: string
          updated_by: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          description?: string
          field_type?: string | null
          format_hint?: string | null
          help_text?: string | null
          id?: string
          key: string
          label: string
          position?: number
          provider_slug?: string | null
          setup_docs_url?: string | null
          updated_at?: string
          updated_by?: string | null
          url: string
        }
        Update: {
          active?: boolean
          category?: string
          description?: string
          field_type?: string | null
          format_hint?: string | null
          help_text?: string | null
          id?: string
          key?: string
          label?: string
          position?: number
          provider_slug?: string | null
          setup_docs_url?: string | null
          updated_at?: string
          updated_by?: string | null
          url?: string
        }
        Relationships: []
      }
      dining_tables: {
        Row: {
          business_id: string
          created_at: string
          id: string
          is_active: boolean
          label: string
          token: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          label: string
          token?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "dining_tables_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      entity_id_aliases: {
        Row: {
          alias: string
          created_at: string
          public_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          public_id: string
          source?: string
        }
        Update: {
          alias?: string
          created_at?: string
          public_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_id_aliases_public_id_fkey"
            columns: ["public_id"]
            isOneToOne: false
            referencedRelation: "entity_ids"
            referencedColumns: ["public_id"]
          },
        ]
      }
      entity_ids: {
        Row: {
          business_id: string | null
          created_at: string
          entity_key: string
          entity_type: string
          group_id: string | null
          public_id: string
          retired_at: string | null
          user_ref: string | null
          can_see_entity: boolean | null
        }
        ComputedFields: "can_see_entity"
        Insert: {
          business_id?: string | null
          created_at?: string
          entity_key: string
          entity_type: string
          group_id?: string | null
          public_id: string
          retired_at?: string | null
          user_ref?: string | null
        }
        Update: {
          business_id?: string | null
          created_at?: string
          entity_key?: string
          entity_type?: string
          group_id?: string | null
          public_id?: string
          retired_at?: string | null
          user_ref?: string | null
        }
        Relationships: []
      }
      exit_requests: {
        Row: {
          business_id: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          decided_by: string | null
          final_payroll_note: string
          handover: NonNullable<Json>
          id: string
          last_day: string
          reason: string
          staff_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          decided_by?: string | null
          final_payroll_note?: string
          handover?: NonNullable<Json>
          id?: string
          last_day: string
          reason?: string
          staff_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          decided_by?: string | null
          final_payroll_note?: string
          handover?: NonNullable<Json>
          id?: string
          last_day?: string
          reason?: string
          staff_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exit_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exit_requests_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          branch_id: string | null
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          description: string
          expense_date: string
          id: string
          paid_by: string
          payment_method: string
          receipt_path: string
          staff_id: string | null
          status: string
          tax_amount: number
          updated_at: string
          vendor: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          branch_id?: string | null
          business_id: string
          category?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          description?: string
          expense_date?: string
          id?: string
          paid_by?: string
          payment_method?: string
          receipt_path?: string
          staff_id?: string | null
          status?: string
          tax_amount?: number
          updated_at?: string
          vendor?: string
        }
        Update: {
          amount?: number
          branch_id?: string | null
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          description?: string
          expense_date?: string
          id?: string
          paid_by?: string
          payment_method?: string
          receipt_path?: string
          staff_id?: string | null
          status?: string
          tax_amount?: number
          updated_at?: string
          vendor?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          description: string
          enabled: boolean
          key: string
          label: string
          plans: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          description?: string
          enabled?: boolean
          key: string
          label: string
          plans?: string[]
          updated_at?: string
        }
        Update: {
          description?: string
          enabled?: boolean
          key?: string
          label?: string
          plans?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      feedback: {
        Row: {
          answers: NonNullable<Json>
          archived_at: string | null
          business_id: string
          comments: string
          consent_contact: boolean
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          email: string
          gender: string
          id: string
          kind: string
          phone: string
          rating: number
          recovery_until: string | null
          service: string
          source: string
          staff_name: string
          status: string
          sub_service: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          archived_at?: string | null
          business_id: string
          comments?: string
          consent_contact?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          email?: string
          gender?: string
          id?: string
          kind: string
          phone?: string
          rating: number
          recovery_until?: string | null
          service?: string
          source?: string
          staff_name?: string
          status?: string
          sub_service?: string
        }
        Update: {
          answers?: NonNullable<Json>
          archived_at?: string | null
          business_id?: string
          comments?: string
          consent_contact?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          email?: string
          gender?: string
          id?: string
          kind?: string
          phone?: string
          rating?: number
          recovery_until?: string | null
          service?: string
          source?: string
          staff_name?: string
          status?: string
          sub_service?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_ledger: {
        Row: {
          amount_paise: number
          business_id: string
          created_at: string
          external_id: string
          fee_paise: number
          id: string
          kind: string
          method: string | null
          occurred_at: string
          source: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          business_id: string
          created_at?: string
          external_id: string
          fee_paise?: number
          id?: string
          kind: string
          method?: string | null
          occurred_at?: string
          source?: string
          source_id: string
        }
        Update: {
          amount_paise?: number
          business_id?: string
          created_at?: string
          external_id?: string
          fee_paise?: number
          id?: string
          kind?: string
          method?: string | null
          occurred_at?: string
          source?: string
          source_id?: string
        }
        Relationships: []
      }
      fraud_events: {
        Row: {
          business_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          resolved: boolean
          resolved_by: string | null
          severity: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind: string
          resolved?: boolean
          resolved_by?: string | null
          severity?: string
        }
        Update: {
          business_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          resolved?: boolean
          resolved_by?: string | null
          severity?: string
        }
        Relationships: []
      }
      growth_campaigns: {
        Row: {
          audience: string
          code: string
          created_at: string
          created_by: string | null
          description: string
          ends_at: string | null
          id: string
          name: string
          org_types: string[]
          purpose: string
          starts_at: string | null
          status: string
          usage_limit: number | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string
          ends_at?: string | null
          id?: string
          name: string
          org_types?: string[]
          purpose?: string
          starts_at?: string | null
          status?: string
          usage_limit?: number | null
        }
        Update: {
          audience?: string
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string
          ends_at?: string | null
          id?: string
          name?: string
          org_types?: string[]
          purpose?: string
          starts_at?: string | null
          status?: string
          usage_limit?: number | null
        }
        Relationships: []
      }
      growth_events: {
        Row: {
          business_id: string
          created_at: string
          destination_id: string
          detail: string
          draft_id: string | null
          event: string
          id: number
          landing_page_id: string | null
          location_id: string | null
          location_name: string
          location_type: string
          platform_key: string
          platform_name: string
          qr_id: string | null
          qr_type: string
          session_id: string | null
          source: string
          staff_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          destination_id?: string
          detail?: string
          draft_id?: string | null
          event: string
          id?: never
          landing_page_id?: string | null
          location_id?: string | null
          location_name?: string
          location_type?: string
          platform_key?: string
          platform_name?: string
          qr_id?: string | null
          qr_type?: string
          session_id?: string | null
          source?: string
          staff_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          destination_id?: string
          detail?: string
          draft_id?: string | null
          event?: string
          id?: never
          landing_page_id?: string | null
          location_id?: string | null
          location_name?: string
          location_type?: string
          platform_key?: string
          platform_name?: string
          qr_id?: string | null
          qr_type?: string
          session_id?: string | null
          source?: string
          staff_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "growth_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_settings: {
        Row: {
          affiliate_default_percent: number
          affiliate_hold_days: number
          affiliate_min_payout_paise: number
          attribution_strategy: string
          attribution_window_days: number
          coupon_reminder_days: number[]
          id: number
          referee_discount_paise: number
          referral_credit_days: number
          referral_enabled: boolean
          referral_min_months: number
          referral_min_payment_paise: number
          referral_requires_approval: boolean
          referrer_reward_paise: number
          tiers: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          affiliate_default_percent?: number
          affiliate_hold_days?: number
          affiliate_min_payout_paise?: number
          attribution_strategy?: string
          attribution_window_days?: number
          coupon_reminder_days?: number[]
          id?: number
          referee_discount_paise?: number
          referral_credit_days?: number
          referral_enabled?: boolean
          referral_min_months?: number
          referral_min_payment_paise?: number
          referral_requires_approval?: boolean
          referrer_reward_paise?: number
          tiers?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          affiliate_default_percent?: number
          affiliate_hold_days?: number
          affiliate_min_payout_paise?: number
          attribution_strategy?: string
          attribution_window_days?: number
          coupon_reminder_days?: number[]
          id?: number
          referee_discount_paise?: number
          referral_credit_days?: number
          referral_enabled?: boolean
          referral_min_months?: number
          referral_min_payment_paise?: number
          referral_requires_approval?: boolean
          referrer_reward_paise?: number
          tiers?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      icon_assignments: {
        Row: {
          created_at: string
          entity_key: string
          icon_key: string
          label: string | null
          note: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_key: string
          icon_key: string
          label?: string | null
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          entity_key?: string
          icon_key?: string
          label?: string | null
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      icon_generation_log: {
        Row: {
          created_at: string
          created_by: string | null
          entity_key: string
          error: string | null
          icon_key: string | null
          id: string
          instruction: string | null
          label: string
          outcome: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          entity_key: string
          error?: string | null
          icon_key?: string | null
          id?: string
          instruction?: string | null
          label: string
          outcome: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entity_key?: string
          error?: string | null
          icon_key?: string | null
          id?: string
          instruction?: string | null
          label?: string
          outcome?: string
        }
        Relationships: []
      }
      id_settings: {
        Row: {
          default_length: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          default_length?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          default_length?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      india_localities: {
        Row: {
          delivery: boolean
          district: string
          district_slug: string
          id: number
          name: string
          office_type: string | null
          pincode: string
          slug: string
          state_slug: string
          taluk: string
        }
        ComputedFields: never
        Insert: {
          delivery?: boolean
          district: string
          district_slug: string
          id?: number
          name: string
          office_type?: string | null
          pincode: string
          slug: string
          state_slug: string
          taluk?: string
        }
        Update: {
          delivery?: boolean
          district?: string
          district_slug?: string
          id?: number
          name?: string
          office_type?: string | null
          pincode?: string
          slug?: string
          state_slug?: string
          taluk?: string
        }
        Relationships: []
      }
      india_mandals: {
        Row: {
          district_slug: string
          id: number
          name: string
          slug: string
          state_slug: string
          villages: number
        }
        ComputedFields: never
        Insert: {
          district_slug: string
          id?: number
          name: string
          slug: string
          state_slug: string
          villages?: number
        }
        Update: {
          district_slug?: string
          id?: number
          name?: string
          slug?: string
          state_slug?: string
          villages?: number
        }
        Relationships: []
      }
      india_places: {
        Row: {
          district_slug: string
          id: number
          mandal_slug: string
          name: string
          pincode: string | null
          slug: string
          source: string
          state_slug: string
        }
        ComputedFields: never
        Insert: {
          district_slug: string
          id?: number
          mandal_slug: string
          name: string
          pincode?: string | null
          slug: string
          source?: string
          state_slug: string
        }
        Update: {
          district_slug?: string
          id?: number
          mandal_slug?: string
          name?: string
          pincode?: string | null
          slug?: string
          source?: string
          state_slug?: string
        }
        Relationships: []
      }
      industry_category_settings: {
        Row: {
          category_id: string
          enabled: boolean
          label: string | null
          position: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          enabled?: boolean
          label?: string | null
          position?: number | null
          updated_at?: string
        }
        Update: {
          category_id?: string
          enabled?: boolean
          label?: string | null
          position?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      integration_credential_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          credential_id: string
          detail: NonNullable<Json>
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          credential_id: string
          detail?: NonNullable<Json>
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          credential_id?: string
          detail?: NonNullable<Json>
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "integration_credential_events_credential_id_fkey"
            columns: ["credential_id"]
            isOneToOne: false
            referencedRelation: "integration_credentials"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_credentials: {
        Row: {
          account_id: string
          business_id: string | null
          client_id: string
          created_at: string
          created_by: string | null
          endpoint: string
          environment: string
          group_id: string | null
          id: string
          label: string
          last_error: string
          last_success_at: string | null
          last_test_at: string | null
          oauth_config: NonNullable<Json>
          oauth_refresh_lease_until: string | null
          project_id: string
          provider: string
          quota_limit: number | null
          redirect_uri: string
          revoked_at: string | null
          rotated_at: string | null
          scope: string
          scopes: string[]
          secret_hints: NonNullable<Json>
          secrets_ciphertext: string | null
          secrets_iv: string | null
          status: string
          token_expires_at: string | null
          updated_at: string
          usage_count: number
          webhook_url: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string
          business_id?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          endpoint?: string
          environment?: string
          group_id?: string | null
          id?: string
          label?: string
          last_error?: string
          last_success_at?: string | null
          last_test_at?: string | null
          oauth_config?: NonNullable<Json>
          oauth_refresh_lease_until?: string | null
          project_id?: string
          provider: string
          quota_limit?: number | null
          redirect_uri?: string
          revoked_at?: string | null
          rotated_at?: string | null
          scope: string
          scopes?: string[]
          secret_hints?: NonNullable<Json>
          secrets_ciphertext?: string | null
          secrets_iv?: string | null
          status?: string
          token_expires_at?: string | null
          updated_at?: string
          usage_count?: number
          webhook_url?: string
        }
        Update: {
          account_id?: string
          business_id?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          endpoint?: string
          environment?: string
          group_id?: string | null
          id?: string
          label?: string
          last_error?: string
          last_success_at?: string | null
          last_test_at?: string | null
          oauth_config?: NonNullable<Json>
          oauth_refresh_lease_until?: string | null
          project_id?: string
          provider?: string
          quota_limit?: number | null
          redirect_uri?: string
          revoked_at?: string | null
          rotated_at?: string | null
          scope?: string
          scopes?: string[]
          secret_hints?: NonNullable<Json>
          secrets_ciphertext?: string | null
          secrets_iv?: string | null
          status?: string
          token_expires_at?: string | null
          updated_at?: string
          usage_count?: number
          webhook_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "integration_credentials_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_credentials_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          invoice_id: string
          method: string
          note: string
          paid_on: string
          reference: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id: string
          method?: string
          note?: string
          paid_on?: string
          reference?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          invoice_id?: string
          method?: string
          note?: string
          paid_on?: string
          reference?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          amount_paid: number
          balance: number
          billing_address: string
          branch_id: string | null
          business_id: string
          cgst: number
          created_at: string
          created_by: string | null
          currency: string
          customer_gstin: string
          customer_id: string | null
          customer_name: string
          discount: number
          due_date: string | null
          id: string
          igst: number
          interstate: boolean
          issue_date: string
          items: NonNullable<Json>
          kind: string
          notes: string
          number: string
          project_id: string | null
          quotation_id: string | null
          related_invoice_id: string | null
          sgst: number
          status: string
          subtotal: number
          tax_total: number
          terms: string
          total: number
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paid?: number
          balance?: number
          billing_address?: string
          branch_id?: string | null
          business_id: string
          cgst?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_gstin?: string
          customer_id?: string | null
          customer_name?: string
          discount?: number
          due_date?: string | null
          id?: string
          igst?: number
          interstate?: boolean
          issue_date?: string
          items?: NonNullable<Json>
          kind?: string
          notes?: string
          number?: string
          project_id?: string | null
          quotation_id?: string | null
          related_invoice_id?: string | null
          sgst?: number
          status?: string
          subtotal?: number
          tax_total?: number
          terms?: string
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          amount_paid?: number
          balance?: number
          billing_address?: string
          branch_id?: string | null
          business_id?: string
          cgst?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_gstin?: string
          customer_id?: string | null
          customer_name?: string
          discount?: number
          due_date?: string | null
          id?: string
          igst?: number
          interstate?: boolean
          issue_date?: string
          items?: NonNullable<Json>
          kind?: string
          notes?: string
          number?: string
          project_id?: string | null
          quotation_id?: string | null
          related_invoice_id?: string | null
          sgst?: number
          status?: string
          subtotal?: number
          tax_total?: number
          terms?: string
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: true
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_related_invoice_id_fkey"
            columns: ["related_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_articles: {
        Row: {
          body: string
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          id: string
          position: number
          published: boolean
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          business_id: string
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          position?: number
          published?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          position?: number
          published?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_articles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      landing_pages: {
        Row: {
          archived_at: string | null
          business_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          id: string
          language: string
          noindex: boolean
          og_image: string
          primary_cta: NonNullable<Json>
          published_at: string | null
          recovery_until: string | null
          secondary_cta: NonNullable<Json>
          sections: NonNullable<Json>
          seo_description: string
          seo_title: string
          slug: string
          status: string
          template: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          business_id: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          id?: string
          language?: string
          noindex?: boolean
          og_image?: string
          primary_cta?: NonNullable<Json>
          published_at?: string | null
          recovery_until?: string | null
          secondary_cta?: NonNullable<Json>
          sections?: NonNullable<Json>
          seo_description?: string
          seo_title?: string
          slug: string
          status?: string
          template?: string
          title: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          business_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          id?: string
          language?: string
          noindex?: boolean
          og_image?: string
          primary_cta?: NonNullable<Json>
          published_at?: string | null
          recovery_until?: string | null
          secondary_cta?: NonNullable<Json>
          sections?: NonNullable<Json>
          seo_description?: string
          seo_title?: string
          slug?: string
          status?: string
          template?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "landing_pages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          answers: NonNullable<Json>
          assigned_staff_id: string | null
          branch_id: string | null
          business_id: string
          campaign: string
          consent: boolean
          created_at: string
          created_by: string | null
          custom: NonNullable<Json>
          customer_id: string | null
          email: string
          expected_close: string | null
          id: string
          interest: string
          landing_page_id: string | null
          lost_reason: string
          message: string
          name: string
          notes: string
          phone: string
          phone_key: string | null
          preferred_contact: string
          preferred_time: string
          source: string
          stage_changed_at: string
          status: string
          updated_at: string
          value: number
          visitor_hash: string
          won_at: string | null
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id: string
          campaign?: string
          consent?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_id?: string | null
          email?: string
          expected_close?: string | null
          id?: string
          interest?: string
          landing_page_id?: string | null
          lost_reason?: string
          message?: string
          name: string
          notes?: string
          phone?: string
          phone_key?: never
          preferred_contact?: string
          preferred_time?: string
          source?: string
          stage_changed_at?: string
          status?: string
          updated_at?: string
          value?: number
          visitor_hash?: string
          won_at?: string | null
        }
        Update: {
          answers?: NonNullable<Json>
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id?: string
          campaign?: string
          consent?: boolean
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_id?: string | null
          email?: string
          expected_close?: string | null
          id?: string
          interest?: string
          landing_page_id?: string | null
          lost_reason?: string
          message?: string
          name?: string
          notes?: string
          phone?: string
          phone_key?: never
          preferred_contact?: string
          preferred_time?: string
          source?: string
          stage_changed_at?: string
          status?: string
          updated_at?: string
          value?: number
          visitor_hash?: string
          won_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_staff_id_fkey"
            columns: ["assigned_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_landing_page_id_fkey"
            columns: ["landing_page_id"]
            isOneToOne: false
            referencedRelation: "landing_pages"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          end_date: string
          half_day: boolean
          id: string
          leave_type: string
          reason: string
          staff_id: string
          start_date: string
          status: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          end_date: string
          half_day?: boolean
          id?: string
          leave_type: string
          reason?: string
          staff_id: string
          start_date: string
          status?: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          end_date?: string
          half_day?: boolean
          id?: string
          leave_type?: string
          reason?: string
          staff_id?: string
          start_date?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_requests_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      legal_holds: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          entity_id: string
          entity_type: string
          id: string
          reason: string
          released_at: string | null
          released_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          entity_id: string
          entity_type: string
          id?: string
          reason: string
          released_at?: string | null
          released_by?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          reason?: string
          released_at?: string | null
          released_by?: string | null
        }
        Relationships: []
      }
      listings: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          last_checked_at: string | null
          listed_address: string
          listed_name: string
          listed_phone: string
          listed_website: string
          mismatches: NonNullable<Json>
          notes: string
          platform: string
          status: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_checked_at?: string | null
          listed_address?: string
          listed_name?: string
          listed_phone?: string
          listed_website?: string
          mismatches?: NonNullable<Json>
          notes?: string
          platform: string
          status?: string
          updated_at?: string
          url?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          last_checked_at?: string | null
          listed_address?: string
          listed_name?: string
          listed_phone?: string
          listed_website?: string
          mismatches?: NonNullable<Json>
          notes?: string
          platform?: string
          status?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "listings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      login_attempts: {
        Row: {
          created_at: string
          id: number
          key_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          key_hash: string
        }
        Update: {
          created_at?: string
          id?: never
          key_hash?: string
        }
        Relationships: []
      }
      loyalty_account_events: {
        Row: {
          account_id: string
          after_value: NonNullable<Json>
          amount: number
          before_value: NonNullable<Json>
          business_id: string
          created_at: string
          created_by: string
          id: string
          kind: string
          reason: string
          request_id: string
          reverses_event_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          after_value: NonNullable<Json>
          amount?: number
          before_value: NonNullable<Json>
          business_id: string
          created_at?: string
          created_by: string
          id?: string
          kind: string
          reason: string
          request_id: string
          reverses_event_id?: string | null
        }
        Update: {
          account_id?: string
          after_value?: NonNullable<Json>
          amount?: number
          before_value?: NonNullable<Json>
          business_id?: string
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          reason?: string
          request_id?: string
          reverses_event_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_account_events_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "loyalty_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_account_events_reverses_event_id_fkey"
            columns: ["reverses_event_id"]
            isOneToOne: false
            referencedRelation: "loyalty_account_events"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_account_wallet_passes: {
        Row: {
          account_id: string
          created_at: string
          last_synced_at: string | null
          object_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          last_synced_at?: string | null
          object_id: string
          status?: string
        }
        Update: {
          account_id?: string
          created_at?: string
          last_synced_at?: string | null
          object_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_account_wallet_passes_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "loyalty_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_account_wallet_queue: {
        Row: {
          account_id: string
          attempts: number
          last_error: string | null
          next_attempt_at: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
        }
        Update: {
          account_id?: string
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_account_wallet_queue_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "loyalty_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_accounts: {
        Row: {
          balance: number
          business_id: string
          card_type: string
          code: string
          created_at: string
          created_by: string
          customer_id: string | null
          expires_at: string | null
          id: string
          program_id: string
          status: string
          tier: string
          updated_at: string
          loyalty_account_balance: number | null
        }
        ComputedFields: "loyalty_account_balance"
        Insert: {
          balance?: number
          business_id: string
          card_type: string
          code?: string
          created_at?: string
          created_by: string
          customer_id?: string | null
          expires_at?: string | null
          id?: string
          program_id: string
          status?: string
          tier?: string
          updated_at?: string
        }
        Update: {
          balance?: number
          business_id?: string
          card_type?: string
          code?: string
          created_at?: string
          created_by?: string
          customer_id?: string | null
          expires_at?: string | null
          id?: string
          program_id?: string
          status?: string
          tier?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_accounts_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "loyalty_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_business_overrides: {
        Row: {
          business_id: string
          expires_at: string | null
          max_points_per_txn: number | null
          max_programs: number | null
          max_referrals_per_month: number | null
          max_stamps_per_action: number | null
          max_stamps_required: number | null
          points_enabled: boolean | null
          reason: string
          referrals_enabled: boolean | null
          stamp_cards_enabled: boolean | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          expires_at?: string | null
          max_points_per_txn?: number | null
          max_programs?: number | null
          max_referrals_per_month?: number | null
          max_stamps_per_action?: number | null
          max_stamps_required?: number | null
          points_enabled?: boolean | null
          reason: string
          referrals_enabled?: boolean | null
          stamp_cards_enabled?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_id?: string
          expires_at?: string | null
          max_points_per_txn?: number | null
          max_programs?: number | null
          max_referrals_per_month?: number | null
          max_stamps_per_action?: number | null
          max_stamps_required?: number | null
          points_enabled?: boolean | null
          reason?: string
          referrals_enabled?: boolean | null
          stamp_cards_enabled?: boolean | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_business_overrides_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_card_events: {
        Row: {
          amount: number
          business_id: string
          card_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string
          request_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          card_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string
          request_id?: string | null
        }
        Update: {
          amount?: number
          business_id?: string
          card_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_card_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_card_events_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "loyalty_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_cards: {
        Row: {
          business_id: string
          code: string
          created_at: string
          customer_id: string | null
          frozen_at: string | null
          frozen_by: string | null
          frozen_reason: string | null
          frozen_scope: string | null
          id: string
          last_stamp_at: string | null
          name: string
          phone: string
          phone_key: string
          program_id: string
          ref_code: string | null
          rewards_available: number
          rewards_redeemed: number
          stamps: number
          total_stamps: number
          wallet_linked_at: string | null
          wallet_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          created_at?: string
          customer_id?: string | null
          frozen_at?: string | null
          frozen_by?: string | null
          frozen_reason?: string | null
          frozen_scope?: string | null
          id?: string
          last_stamp_at?: string | null
          name: string
          phone: string
          phone_key: string
          program_id: string
          ref_code?: string | null
          rewards_available?: number
          rewards_redeemed?: number
          stamps?: number
          total_stamps?: number
          wallet_linked_at?: string | null
          wallet_user_id?: string | null
        }
        Update: {
          business_id?: string
          code?: string
          created_at?: string
          customer_id?: string | null
          frozen_at?: string | null
          frozen_by?: string | null
          frozen_reason?: string | null
          frozen_scope?: string | null
          id?: string
          last_stamp_at?: string | null
          name?: string
          phone?: string
          phone_key?: string
          program_id?: string
          ref_code?: string | null
          rewards_available?: number
          rewards_redeemed?: number
          stamps?: number
          total_stamps?: number
          wallet_linked_at?: string | null
          wallet_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_cards_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_cards_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_cards_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "loyalty_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_corrections: {
        Row: {
          after_value: NonNullable<Json>
          before_value: NonNullable<Json>
          business_id: string
          created_at: string
          created_by: string
          id: string
          reason: string
          request_id: string
          target_id: string
          target_kind: string
        }
        ComputedFields: never
        Insert: {
          after_value: NonNullable<Json>
          before_value: NonNullable<Json>
          business_id: string
          created_at?: string
          created_by: string
          id?: string
          reason: string
          request_id: string
          target_id: string
          target_kind: string
        }
        Update: {
          after_value?: NonNullable<Json>
          before_value?: NonNullable<Json>
          business_id?: string
          created_at?: string
          created_by?: string
          id?: string
          reason?: string
          request_id?: string
          target_id?: string
          target_kind?: string
        }
        Relationships: []
      }
      loyalty_ledger: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          customer_id: string | null
          id: string
          note: string
          points: number
          reason: string
          reference: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          id?: string
          note?: string
          points: number
          reason?: string
          reference?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          id?: string
          note?: string
          points?: number
          reason?: string
          reference?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_ledger_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_ledger_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_platform_settings: {
        Row: {
          customer_delete_allowed: string[]
          customer_delete_default: string
          id: boolean
          max_friend_bonus: number
          max_points_per_txn: number
          max_programs: number
          max_referrals_per_customer: number
          max_referrals_per_month: number
          max_referrer_bonus: number
          max_stamps_per_action: number
          max_stamps_required: number
          min_cooldown_minutes: number
          points_enabled: boolean
          referral_valid_days: number
          referrals_enabled: boolean
          stamp_cards_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_delete_allowed?: string[]
          customer_delete_default?: string
          id?: boolean
          max_friend_bonus?: number
          max_points_per_txn?: number
          max_programs?: number
          max_referrals_per_customer?: number
          max_referrals_per_month?: number
          max_referrer_bonus?: number
          max_stamps_per_action?: number
          max_stamps_required?: number
          min_cooldown_minutes?: number
          points_enabled?: boolean
          referral_valid_days?: number
          referrals_enabled?: boolean
          stamp_cards_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          customer_delete_allowed?: string[]
          customer_delete_default?: string
          id?: boolean
          max_friend_bonus?: number
          max_points_per_txn?: number
          max_programs?: number
          max_referrals_per_customer?: number
          max_referrals_per_month?: number
          max_referrer_bonus?: number
          max_stamps_per_action?: number
          max_stamps_required?: number
          min_cooldown_minutes?: number
          points_enabled?: boolean
          referral_valid_days?: number
          referrals_enabled?: boolean
          stamp_cards_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      loyalty_program_drafts: {
        Row: {
          business_id: string
          card_type: string
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          id: string
          step: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          card_type: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          id?: string
          step?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          card_type?: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          id?: string
          step?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_program_drafts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_programs: {
        Row: {
          account_tiers: string[]
          active: boolean
          archive_reason: string | null
          archived_at: string | null
          business_id: string
          card_type: string
          color: string
          cooldown_minutes: number
          created_at: string
          created_by: string | null
          description: string
          friend_bonus_stamps: number
          id: string
          name: string
          pack_price: number | null
          pack_valid_days: number | null
          pack_visits: number | null
          referral_enabled: boolean
          referral_monthly_limit: number
          referrer_bonus_stamps: number
          reward: string
          source_rules: Json | null
          stamps_required: number
          status: string
          status_before_archive: string | null
          updated_at: string
          visits_per_redeem: number
        }
        ComputedFields: never
        Insert: {
          account_tiers?: string[]
          active?: boolean
          archive_reason?: string | null
          archived_at?: string | null
          business_id: string
          card_type?: string
          color?: string
          cooldown_minutes?: number
          created_at?: string
          created_by?: string | null
          description?: string
          friend_bonus_stamps?: number
          id?: string
          name: string
          pack_price?: number | null
          pack_valid_days?: number | null
          pack_visits?: number | null
          referral_enabled?: boolean
          referral_monthly_limit?: number
          referrer_bonus_stamps?: number
          reward: string
          source_rules?: Json | null
          stamps_required?: number
          status?: string
          status_before_archive?: string | null
          updated_at?: string
          visits_per_redeem?: number
        }
        Update: {
          account_tiers?: string[]
          active?: boolean
          archive_reason?: string | null
          archived_at?: string | null
          business_id?: string
          card_type?: string
          color?: string
          cooldown_minutes?: number
          created_at?: string
          created_by?: string | null
          description?: string
          friend_bonus_stamps?: number
          id?: string
          name?: string
          pack_price?: number | null
          pack_valid_days?: number | null
          pack_visits?: number | null
          referral_enabled?: boolean
          referral_monthly_limit?: number
          referrer_bonus_stamps?: number
          reward?: string
          source_rules?: Json | null
          stamps_required?: number
          status?: string
          status_before_archive?: string | null
          updated_at?: string
          visits_per_redeem?: number
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_programs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_referrals: {
        Row: {
          business_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decided_note: string | null
          friend_bonus: number
          id: string
          program_id: string
          referred_card_id: string
          referrer_bonus: number
          referrer_card_id: string
          reject_reason: string | null
          rewarded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_note?: string | null
          friend_bonus?: number
          id?: string
          program_id: string
          referred_card_id: string
          referrer_bonus?: number
          referrer_card_id: string
          reject_reason?: string | null
          rewarded_at?: string | null
          status?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_note?: string | null
          friend_bonus?: number
          id?: string
          program_id?: string
          referred_card_id?: string
          referrer_bonus?: number
          referrer_card_id?: string
          reject_reason?: string | null
          rewarded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_referrals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_referrals_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "loyalty_programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_referrals_referred_card_id_fkey"
            columns: ["referred_card_id"]
            isOneToOne: true
            referencedRelation: "loyalty_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_referrals_referrer_card_id_fkey"
            columns: ["referrer_card_id"]
            isOneToOne: false
            referencedRelation: "loyalty_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_settings: {
        Row: {
          business_id: string
          enabled: boolean
          point_value: number
          points_per_100: number
          referral_points: number
          tiers: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          enabled?: boolean
          point_value?: number
          points_per_100?: number
          referral_points?: number
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          business_id?: string
          enabled?: boolean
          point_value?: number
          points_per_100?: number
          referral_points?: number
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_source_requests: {
        Row: {
          account_id: string
          action: string
          business_id: string
          created_at: string
          created_by: string
          id: string
          input: NonNullable<Json>
          request_id: string
          result: NonNullable<Json>
          rules_snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          account_id: string
          action: string
          business_id: string
          created_at?: string
          created_by: string
          id?: string
          input: NonNullable<Json>
          request_id: string
          result: NonNullable<Json>
          rules_snapshot: NonNullable<Json>
        }
        Update: {
          account_id?: string
          action?: string
          business_id?: string
          created_at?: string
          created_by?: string
          id?: string
          input?: NonNullable<Json>
          request_id?: string
          result?: NonNullable<Json>
          rules_snapshot?: NonNullable<Json>
        }
        Relationships: []
      }
      loyalty_visit_pack_events: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string
          pack_id: string
          request_id: string | null
          reverses_event_id: string | null
          visits: number
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string
          pack_id: string
          request_id?: string | null
          reverses_event_id?: string | null
          visits?: number
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string
          pack_id?: string
          request_id?: string | null
          reverses_event_id?: string | null
          visits?: number
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_visit_pack_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_visit_pack_events_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "loyalty_visit_packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_visit_pack_events_reverses_event_id_fkey"
            columns: ["reverses_event_id"]
            isOneToOne: false
            referencedRelation: "loyalty_visit_pack_events"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_visit_packs: {
        Row: {
          business_id: string
          code: string
          customer_id: string | null
          expires_at: string | null
          id: string
          name: string
          phone: string
          phone_key: string
          price_paid: number
          program_id: string
          refunded_amount: number | null
          refunded_at: string | null
          sold_at: string
          sold_by: string | null
          status: string
          visits_total: number
          visits_used: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          customer_id?: string | null
          expires_at?: string | null
          id?: string
          name: string
          phone: string
          phone_key: string
          price_paid?: number
          program_id: string
          refunded_amount?: number | null
          refunded_at?: string | null
          sold_at?: string
          sold_by?: string | null
          status?: string
          visits_total: number
          visits_used?: number
        }
        Update: {
          business_id?: string
          code?: string
          customer_id?: string | null
          expires_at?: string | null
          id?: string
          name?: string
          phone?: string
          phone_key?: string
          price_paid?: number
          program_id?: string
          refunded_amount?: number | null
          refunded_at?: string | null
          sold_at?: string
          sold_by?: string | null
          status?: string
          visits_total?: number
          visits_used?: number
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_visit_packs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_visit_packs_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_visit_packs_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "loyalty_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_campaigns: {
        Row: {
          budget: number
          business_id: string
          channel: string
          created_at: string
          created_by: string | null
          end_date: string | null
          goal: string
          id: string
          leads_count: number
          name: string
          notes: string
          revenue: number
          spent: number
          start_date: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          budget?: number
          business_id: string
          channel?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          goal?: string
          id?: string
          leads_count?: number
          name: string
          notes?: string
          revenue?: number
          spent?: number
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          budget?: number
          business_id?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          goal?: string
          id?: string
          leads_count?: number
          name?: string
          notes?: string
          revenue?: number
          spent?: number
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_campaigns_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_plans: {
        Row: {
          annual_price: number | null
          campaign_limit: number | null
          coupon_limit: number | null
          created_at: string
          description: string
          features: string[]
          id: string
          is_public: boolean
          monthly_price: number
          name: string
          qr_limit: number | null
          reach_limit: number | null
          status: string
          tier: string
          updated_at: string
          voucher_limit: number | null
        }
        ComputedFields: never
        Insert: {
          annual_price?: number | null
          campaign_limit?: number | null
          coupon_limit?: number | null
          created_at?: string
          description?: string
          features?: string[]
          id: string
          is_public?: boolean
          monthly_price?: number
          name: string
          qr_limit?: number | null
          reach_limit?: number | null
          status?: string
          tier?: string
          updated_at?: string
          voucher_limit?: number | null
        }
        Update: {
          annual_price?: number | null
          campaign_limit?: number | null
          coupon_limit?: number | null
          created_at?: string
          description?: string
          features?: string[]
          id?: string
          is_public?: boolean
          monthly_price?: number
          name?: string
          qr_limit?: number | null
          reach_limit?: number | null
          status?: string
          tier?: string
          updated_at?: string
          voucher_limit?: number | null
        }
        Relationships: []
      }
      media_assets: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          name: string
          tags: string[]
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name: string
          tags?: string[]
          updated_at?: string
          url: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name?: string
          tags?: string[]
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      nfc_chips: {
        Row: {
          branch_id: string | null
          business_id: string | null
          chip_uid: string | null
          created_at: string
          fixed_url: string
          id: string
          label: string
          last_written_url: string
          locked_at: string | null
          product_id: string | null
          smart_code_id: string | null
          staff_id: string | null
          status: string
          target_url: string
          updated_at: string
          url_mode: string
          verified_at: string | null
          writable: boolean
          written_at: string | null
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id?: string | null
          chip_uid?: string | null
          created_at?: string
          fixed_url?: string
          id?: string
          label?: string
          last_written_url?: string
          locked_at?: string | null
          product_id?: string | null
          smart_code_id?: string | null
          staff_id?: string | null
          status?: string
          target_url?: string
          updated_at?: string
          url_mode: string
          verified_at?: string | null
          writable?: boolean
          written_at?: string | null
        }
        Update: {
          branch_id?: string | null
          business_id?: string | null
          chip_uid?: string | null
          created_at?: string
          fixed_url?: string
          id?: string
          label?: string
          last_written_url?: string
          locked_at?: string | null
          product_id?: string | null
          smart_code_id?: string | null
          staff_id?: string | null
          status?: string
          target_url?: string
          updated_at?: string
          url_mode?: string
          verified_at?: string | null
          writable?: boolean
          written_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nfc_chips_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nfc_chips_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nfc_chips_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "physical_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nfc_chips_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      nfc_encoding_logs: {
        Row: {
          action: string
          actor_id: string | null
          chip_id: string
          chip_uid: string
          created_at: string
          detail: string
          id: number
          method: string
          success: boolean
          url: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          chip_id: string
          chip_uid?: string
          created_at?: string
          detail?: string
          id?: never
          method: string
          success: boolean
          url?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          chip_id?: string
          chip_uid?: string
          created_at?: string
          detail?: string
          id?: never
          method?: string
          success?: boolean
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "nfc_encoding_logs_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "nfc_chips"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_prefs: {
        Row: {
          enabled: boolean
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          kind: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          business_id: string | null
          created_at: string
          id: string
          kind: string
          link: string
          read_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          business_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          link?: string
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          business_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          link?: string
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      org_units: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          lead_staff_id: string | null
          name: string
          notes: string
          parent_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          lead_staff_id?: string | null
          name: string
          notes?: string
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          lead_staff_id?: string | null
          name?: string
          notes?: string
          parent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_units_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_units_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_units_lead_staff_id_fkey"
            columns: ["lead_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_units_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "org_units"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_departments: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          group_id: string
          id: string
          name: string
          parent_id: string | null
          region: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          group_id: string
          id?: string
          name: string
          parent_id?: string | null
          region?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          group_id?: string
          id?: string
          name?: string
          parent_id?: string | null
          region?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_departments_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_departments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "organization_departments"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          business_ids: string[]
          created_at: string
          department_id: string | null
          email: string
          group_id: string
          id: string
          invited_by: string | null
          role: string
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_ids?: string[]
          created_at?: string
          department_id?: string | null
          email: string
          group_id: string
          id?: string
          invited_by?: string | null
          role: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          business_ids?: string[]
          created_at?: string
          department_id?: string | null
          email?: string
          group_id?: string
          id?: string
          invited_by?: string | null
          role?: string
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "organization_departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_permissions: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          group_id: string
          id: string
          key: string
          mode: string
          reason: string
          set_by_org: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          group_id: string
          id?: string
          key: string
          mode: string
          reason?: string
          set_by_org?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          group_id?: string
          id?: string
          key?: string
          mode?: string
          reason?: string
          set_by_org?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "organization_permissions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_permissions_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "access_permissions"
            referencedColumns: ["key"]
          },
        ]
      }
      owner_accounts: {
        Row: {
          business_id: string
          created_at: string
          credentials_delivered: boolean
          full_name: string
          login_email: string
          mobile: string
          must_change_password: boolean
          temp_password_expires_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          credentials_delivered?: boolean
          full_name?: string
          login_email: string
          mobile?: string
          must_change_password?: boolean
          temp_password_expires_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          credentials_delivered?: boolean
          full_name?: string
          login_email?: string
          mobile?: string
          must_change_password?: boolean
          temp_password_expires_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "owner_accounts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_refunds: {
        Row: {
          amount_paise: number
          business_id: string
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          payment_id: string
          reason: string
          rzp_payment_id: string
          rzp_refund_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          business_id: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          payment_id: string
          reason?: string
          rzp_payment_id: string
          rzp_refund_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_paise?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          payment_id?: string
          reason?: string
          rzp_payment_id?: string
          rzp_refund_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_records: {
        Row: {
          affiliate_id: string
          amount_paise: number
          created_at: string
          created_by: string | null
          id: string
          method: string
          paid_on: string
          reference: string
        }
        ComputedFields: never
        Insert: {
          affiliate_id: string
          amount_paise: number
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          paid_on?: string
          reference?: string
        }
        Update: {
          affiliate_id?: string
          amount_paise?: number
          created_at?: string
          created_by?: string | null
          id?: string
          method?: string
          paid_on?: string
          reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_records_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_items: {
        Row: {
          allowances: NonNullable<Json>
          base_amount: number
          basic: number
          business_id: string
          commission: number
          days_present: number
          deductions: NonNullable<Json>
          employee_code: string
          gross: number
          hours_worked: number
          id: string
          incentives: number
          job_title: string
          net: number
          note: string
          overtime_hours: number
          overtime_pay: number
          pay_type: string
          period: string
          reimbursements: number
          run_id: string
          staff_id: string | null
          staff_name: string
          total_deductions: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowances?: NonNullable<Json>
          base_amount?: number
          basic?: number
          business_id: string
          commission?: number
          days_present?: number
          deductions?: NonNullable<Json>
          employee_code?: string
          gross?: number
          hours_worked?: number
          id?: string
          incentives?: number
          job_title?: string
          net?: number
          note?: string
          overtime_hours?: number
          overtime_pay?: number
          pay_type?: string
          period: string
          reimbursements?: number
          run_id: string
          staff_id?: string | null
          staff_name?: string
          total_deductions?: number
          updated_at?: string
        }
        Update: {
          allowances?: NonNullable<Json>
          base_amount?: number
          basic?: number
          business_id?: string
          commission?: number
          days_present?: number
          deductions?: NonNullable<Json>
          employee_code?: string
          gross?: number
          hours_worked?: number
          id?: string
          incentives?: number
          job_title?: string
          net?: number
          note?: string
          overtime_hours?: number
          overtime_pay?: number
          pay_type?: string
          period?: string
          reimbursements?: number
          run_id?: string
          staff_id?: string | null
          staff_name?: string
          total_deductions?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_items_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          note: string
          period: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          period: string
          status?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          period?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_runs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      permission_audit_logs: {
        Row: {
          actor_id: string | null
          after: Json | null
          before: Json | null
          created_at: string
          id: string
          key: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          key?: string
          target_id: string
          target_type: string
        }
        Update: {
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          key?: string
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      permission_catalog: {
        Row: {
          key: string
          label: string
          module: string
          position: number
        }
        ComputedFields: never
        Insert: {
          key: string
          label: string
          module: string
          position?: number
        }
        Update: {
          key?: string
          label?: string
          module?: string
          position?: number
        }
        Relationships: []
      }
      permission_requests: {
        Row: {
          business_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          expires_at: string | null
          id: string
          permission_key: string
          reason: string
          requested_by: string
          requested_days: number | null
          requester_email: string
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          expires_at?: string | null
          id?: string
          permission_key: string
          reason?: string
          requested_by?: string
          requested_days?: number | null
          requester_email?: string
          status?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          expires_at?: string | null
          id?: string
          permission_key?: string
          reason?: string
          requested_by?: string
          requested_days?: number | null
          requester_email?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "permission_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      physical_orders: {
        Row: {
          business_id: string | null
          created_at: string
          customer_name: string
          id: string
          notes: string
          product_id: string
          quantity: number
          status: string
          total: number | null
          tracking: string
          unit_price: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          customer_name?: string
          id?: string
          notes?: string
          product_id: string
          quantity: number
          status?: string
          total?: never
          tracking?: string
          unit_price?: number
          updated_at?: string
        }
        Update: {
          business_id?: string | null
          created_at?: string
          customer_name?: string
          id?: string
          notes?: string
          product_id?: string
          quantity?: number
          status?: string
          total?: never
          tracking?: string
          unit_price?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "physical_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "physical_orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "physical_products"
            referencedColumns: ["id"]
          },
        ]
      }
      physical_products: {
        Row: {
          created_at: string
          description: string
          format: string
          id: string
          is_active: boolean
          low_stock_at: number
          name: string
          price_inr: number
          stock_on_hand: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          format: string
          id?: string
          is_active?: boolean
          low_stock_at?: number
          name: string
          price_inr?: number
          stock_on_hand?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          format?: string
          id?: string
          is_active?: boolean
          low_stock_at?: number
          name?: string
          price_inr?: number
          stock_on_hand?: number
          updated_at?: string
        }
        Relationships: []
      }
      physical_stock_movements: {
        Row: {
          actor_id: string | null
          change: number
          created_at: string
          id: number
          note: string
          product_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          change: number
          created_at?: string
          id?: never
          note?: string
          product_id: string
          reason: string
        }
        Update: {
          actor_id?: string | null
          change?: number
          created_at?: string
          id?: never
          note?: string
          product_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "physical_stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "physical_products"
            referencedColumns: ["id"]
          },
        ]
      }
      place_id_history: {
        Row: {
          action: string
          actor_id: string | null
          after: Json | null
          before: Json | null
          business_id: string
          created_at: string
          id: number
          record_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          business_id: string
          created_at?: string
          id?: never
          record_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          business_id?: string
          created_at?: string
          id?: never
          record_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_id_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      place_id_records: {
        Row: {
          address: string
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          credential_id: string | null
          id: string
          is_primary: boolean
          label: string
          last_verified_at: string | null
          latitude: number | null
          longitude: number | null
          maps_url: string
          place_id: string
          updated_at: string
          verification_note: string
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          credential_id?: string | null
          id?: string
          is_primary?: boolean
          label?: string
          last_verified_at?: string | null
          latitude?: number | null
          longitude?: number | null
          maps_url?: string
          place_id: string
          updated_at?: string
          verification_note?: string
          verification_status?: string
        }
        Update: {
          address?: string
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          credential_id?: string | null
          id?: string
          is_primary?: boolean
          label?: string
          last_verified_at?: string | null
          latitude?: number | null
          longitude?: number | null
          maps_url?: string
          place_id?: string
          updated_at?: string
          verification_note?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "place_id_records_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_id_records_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "place_id_records_credential_id_fkey"
            columns: ["credential_id"]
            isOneToOne: false
            referencedRelation: "integration_credentials"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_addons: {
        Row: {
          active: boolean
          created_at: string
          description: string
          id: string
          name: string
          price: number
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          name: string
          price?: number
          unit?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          name?: string
          price?: number
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      plan_price_history: {
        Row: {
          annual_price: number | null
          changed_by: string | null
          created_at: string
          effective_from: string
          half_yearly_price: number | null
          id: string
          lifetime_price: number | null
          monthly_price: number | null
          notes: string
          plan_id: string
          quarterly_price: number | null
          setup_fee: number
        }
        ComputedFields: never
        Insert: {
          annual_price?: number | null
          changed_by?: string | null
          created_at?: string
          effective_from?: string
          half_yearly_price?: number | null
          id?: string
          lifetime_price?: number | null
          monthly_price?: number | null
          notes?: string
          plan_id: string
          quarterly_price?: number | null
          setup_fee?: number
        }
        Update: {
          annual_price?: number | null
          changed_by?: string | null
          created_at?: string
          effective_from?: string
          half_yearly_price?: number | null
          id?: string
          lifetime_price?: number | null
          monthly_price?: number | null
          notes?: string
          plan_id?: string
          quarterly_price?: number | null
          setup_fee?: number
        }
        Relationships: [
          {
            foreignKeyName: "plan_price_history_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          annual_price: number | null
          api_access: boolean
          created_at: string
          currency: string
          custom_business_id: string | null
          description: string
          effective_from: string
          features: string[] | null
          grandfather_existing: boolean
          half_yearly_price: number | null
          id: string
          is_custom: boolean
          is_public: boolean
          lifetime_price: number | null
          max_agency_clients: number | null
          max_ai_drafts_month: number | null
          max_ai_requests_month: number | null
          max_bookings_month: number | null
          max_branches: number | null
          max_businesses: number | null
          max_departments: number | null
          max_nfc_chips: number | null
          max_qr_codes: number | null
          max_quotations_month: number | null
          max_staff: number | null
          max_storage_mb: number | null
          monthly_price: number | null
          name: string
          plan_category: string
          position: number
          quarterly_price: number | null
          setup_fee: number
          status: string
          support_level: string
          tax_included: boolean
          trial_days: number
          updated_at: string
          white_label: boolean
        }
        ComputedFields: never
        Insert: {
          annual_price?: number | null
          api_access?: boolean
          created_at?: string
          currency?: string
          custom_business_id?: string | null
          description?: string
          effective_from?: string
          features?: string[] | null
          grandfather_existing?: boolean
          half_yearly_price?: number | null
          id: string
          is_custom?: boolean
          is_public?: boolean
          lifetime_price?: number | null
          max_agency_clients?: number | null
          max_ai_drafts_month?: number | null
          max_ai_requests_month?: number | null
          max_bookings_month?: number | null
          max_branches?: number | null
          max_businesses?: number | null
          max_departments?: number | null
          max_nfc_chips?: number | null
          max_qr_codes?: number | null
          max_quotations_month?: number | null
          max_staff?: number | null
          max_storage_mb?: number | null
          monthly_price?: number | null
          name: string
          plan_category?: string
          position?: number
          quarterly_price?: number | null
          setup_fee?: number
          status?: string
          support_level?: string
          tax_included?: boolean
          trial_days?: number
          updated_at?: string
          white_label?: boolean
        }
        Update: {
          annual_price?: number | null
          api_access?: boolean
          created_at?: string
          currency?: string
          custom_business_id?: string | null
          description?: string
          effective_from?: string
          features?: string[] | null
          grandfather_existing?: boolean
          half_yearly_price?: number | null
          id?: string
          is_custom?: boolean
          is_public?: boolean
          lifetime_price?: number | null
          max_agency_clients?: number | null
          max_ai_drafts_month?: number | null
          max_ai_requests_month?: number | null
          max_bookings_month?: number | null
          max_branches?: number | null
          max_businesses?: number | null
          max_departments?: number | null
          max_nfc_chips?: number | null
          max_qr_codes?: number | null
          max_quotations_month?: number | null
          max_staff?: number | null
          max_storage_mb?: number | null
          monthly_price?: number | null
          name?: string
          plan_category?: string
          position?: number
          quarterly_price?: number | null
          setup_fee?: number
          status?: string
          support_level?: string
          tax_included?: boolean
          trial_days?: number
          updated_at?: string
          white_label?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "plans_custom_business_id_fkey"
            columns: ["custom_business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admin_roles: {
        Row: {
          active: boolean
          created_at: string
          description: string
          id: string
          is_system: boolean
          key: string | null
          name: string
          permissions: string[]
          read_only: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          is_system?: boolean
          key?: string | null
          name: string
          permissions?: string[]
          read_only?: boolean
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          is_system?: boolean
          key?: string | null
          name?: string
          permissions?: string[]
          read_only?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          active: boolean
          created_at: string
          email: string
          granted_by: string | null
          id: string
          note: string
          role_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          email?: string
          granted_by?: string | null
          id?: string
          note?: string
          role_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          email?: string
          granted_by?: string | null
          id?: string
          note?: string
          role_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_admins_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "platform_admin_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_discounts: {
        Row: {
          auto_apply: boolean
          created_at: string
          created_by: string | null
          discount_category: string
          discount_type: string
          discount_value: number
          eligible_account_types: string[]
          eligible_plan_ids: string[]
          id: string
          max_discount_paise: number | null
          min_order_paise: number
          name: string
          priority: number
          stackable: boolean
          status: string
          updated_at: string
          valid_from: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          auto_apply?: boolean
          created_at?: string
          created_by?: string | null
          discount_category?: string
          discount_type?: string
          discount_value: number
          eligible_account_types?: string[]
          eligible_plan_ids?: string[]
          id?: string
          max_discount_paise?: number | null
          min_order_paise?: number
          name: string
          priority?: number
          stackable?: boolean
          status?: string
          updated_at?: string
          valid_from?: string
          valid_until?: string | null
        }
        Update: {
          auto_apply?: boolean
          created_at?: string
          created_by?: string | null
          discount_category?: string
          discount_type?: string
          discount_value?: number
          eligible_account_types?: string[]
          eligible_plan_ids?: string[]
          id?: string
          max_discount_paise?: number | null
          min_order_paise?: number
          name?: string
          priority?: number
          stackable?: boolean
          status?: string
          updated_at?: string
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: []
      }
      platform_referrals: {
        Row: {
          code_id: string
          created_at: string
          decided_at: string | null
          id: string
          qualifying_payment_id: string | null
          reason: string
          referred_business_id: string
          referred_user_id: string | null
          reward_paise: number
          status: string
        }
        ComputedFields: never
        Insert: {
          code_id: string
          created_at?: string
          decided_at?: string | null
          id?: string
          qualifying_payment_id?: string | null
          reason?: string
          referred_business_id: string
          referred_user_id?: string | null
          reward_paise?: number
          status?: string
        }
        Update: {
          code_id?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          qualifying_payment_id?: string | null
          reason?: string
          referred_business_id?: string
          referred_user_id?: string | null
          reward_paise?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_referrals_qualifying_payment_id_fkey"
            columns: ["qualifying_payment_id"]
            isOneToOne: false
            referencedRelation: "subscription_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_referrals_referred_business_id_fkey"
            columns: ["referred_business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_theme_policy: {
        Row: {
          enforce: boolean
          id: boolean
          mode: string
          palette: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enforce?: boolean
          id?: boolean
          mode?: string
          palette?: string
          updated_at?: string
        }
        Update: {
          enforce?: boolean
          id?: boolean
          mode?: string
          palette?: string
          updated_at?: string
        }
        Relationships: []
      }
      platform_vouchers: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          discount_type: string
          expires_at: string | null
          id: string
          max_uses: number
          name: string
          percent_value: number | null
          remaining_paise: number
          status: string
          target_business_id: string | null
          updated_at: string
          used_count: number
          value_paise: number
          voucher_kind: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          discount_type?: string
          expires_at?: string | null
          id?: string
          max_uses?: number
          name?: string
          percent_value?: number | null
          remaining_paise?: number
          status?: string
          target_business_id?: string | null
          updated_at?: string
          used_count?: number
          value_paise?: number
          voucher_kind?: string
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          discount_type?: string
          expires_at?: string | null
          id?: string
          max_uses?: number
          name?: string
          percent_value?: number | null
          remaining_paise?: number
          status?: string
          target_business_id?: string | null
          updated_at?: string
          used_count?: number
          value_paise?: number
          voucher_kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_vouchers_target_business_id_fkey"
            columns: ["target_business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      print_card_designs: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          design: NonNullable<Json>
          design_category: string
          double_sided: boolean
          dpi: number
          global_template_id: string | null
          global_template_version: number | null
          height_mm: number
          height_value: number | null
          id: string
          kind: string
          name: string
          nfc_mode: string
          nfc_url: string | null
          orientation: string
          qr_url: string | null
          size_preset: string
          source: Json | null
          template_key: string | null
          unit: string
          updated_at: string
          width_mm: number
          width_value: number | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          design?: NonNullable<Json>
          design_category?: string
          double_sided?: boolean
          dpi?: number
          global_template_id?: string | null
          global_template_version?: number | null
          height_mm: number
          height_value?: number | null
          id?: string
          kind?: string
          name: string
          nfc_mode?: string
          nfc_url?: string | null
          orientation?: string
          qr_url?: string | null
          size_preset?: string
          source?: Json | null
          template_key?: string | null
          unit?: string
          updated_at?: string
          width_mm: number
          width_value?: number | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          design?: NonNullable<Json>
          design_category?: string
          double_sided?: boolean
          dpi?: number
          global_template_id?: string | null
          global_template_version?: number | null
          height_mm?: number
          height_value?: number | null
          id?: string
          kind?: string
          name?: string
          nfc_mode?: string
          nfc_url?: string | null
          orientation?: string
          qr_url?: string | null
          size_preset?: string
          source?: Json | null
          template_key?: string | null
          unit?: string
          updated_at?: string
          width_mm?: number
          width_value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "print_card_designs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "print_card_designs_global_template_id_fkey"
            columns: ["global_template_id"]
            isOneToOne: false
            referencedRelation: "qr_design_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      product_branch_prices: {
        Row: {
          branch_id: string
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          price: number
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id: string
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          price: number
          product_id: string
          updated_at?: string
        }
        Update: {
          branch_id?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          price?: number
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_branch_prices_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_branch_prices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_branch_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          active: boolean
          barcode: string
          business_id: string
          category: string
          cost: number
          created_at: string
          created_by: string | null
          custom: NonNullable<Json>
          description: string
          duration_minutes: number | null
          featured: boolean
          hsn: string
          id: string
          image_url: string
          image_urls: string[]
          kind: string
          name: string
          price: number
          price_mode: string
          reorder_level: number
          sale_price: number | null
          show_in_shop: boolean
          sku: string
          stock_qty: number
          tags: string[]
          tax_rate: number
          track_stock: boolean
          unit: string
          updated_at: string
          variants: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          barcode?: string
          business_id: string
          category?: string
          cost?: number
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          description?: string
          duration_minutes?: number | null
          featured?: boolean
          hsn?: string
          id?: string
          image_url?: string
          image_urls?: string[]
          kind?: string
          name: string
          price?: number
          price_mode?: string
          reorder_level?: number
          sale_price?: number | null
          show_in_shop?: boolean
          sku?: string
          stock_qty?: number
          tags?: string[]
          tax_rate?: number
          track_stock?: boolean
          unit?: string
          updated_at?: string
          variants?: NonNullable<Json>
        }
        Update: {
          active?: boolean
          barcode?: string
          business_id?: string
          category?: string
          cost?: number
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          description?: string
          duration_minutes?: number | null
          featured?: boolean
          hsn?: string
          id?: string
          image_url?: string
          image_urls?: string[]
          kind?: string
          name?: string
          price?: number
          price_mode?: string
          reorder_level?: number
          sale_price?: number | null
          show_in_shop?: boolean
          sku?: string
          stock_qty?: number
          tags?: string[]
          tax_rate?: number
          track_stock?: boolean
          unit?: string
          updated_at?: string
          variants?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      project_items: {
        Row: {
          assignee_staff_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          depends_on: string | null
          due_date: string | null
          id: string
          kind: string
          position: number
          progress: number
          project_id: string
          start_date: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee_staff_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          depends_on?: string | null
          due_date?: string | null
          id?: string
          kind?: string
          position?: number
          progress?: number
          project_id: string
          start_date?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee_staff_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          depends_on?: string | null
          due_date?: string | null
          id?: string
          kind?: string
          position?: number
          progress?: number
          project_id?: string
          start_date?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_items_assignee_staff_id_fkey"
            columns: ["assignee_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_items_depends_on_fkey"
            columns: ["depends_on"]
            isOneToOne: false
            referencedRelation: "project_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_items_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          budget: number
          business_id: string
          created_at: string
          created_by: string | null
          custom: NonNullable<Json>
          customer_id: string | null
          description: string
          due_date: string | null
          hourly_rate: number
          id: string
          manager_staff_id: string | null
          name: string
          number: string
          start_date: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          budget?: number
          business_id: string
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_id?: string | null
          description?: string
          due_date?: string | null
          hourly_rate?: number
          id?: string
          manager_staff_id?: string | null
          name: string
          number?: string
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          budget?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          custom?: NonNullable<Json>
          customer_id?: string | null
          description?: string
          due_date?: string | null
          hourly_rate?: number
          id?: string
          manager_staff_id?: string | null
          name?: string
          number?: string
          start_date?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_manager_staff_id_fkey"
            columns: ["manager_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_wallet_ledger: {
        Row: {
          amount_paise: number
          business_id: string
          created_at: string
          created_by: string | null
          credit_type: string
          entry_type: string
          expires_at: string | null
          id: string
          idempotency_key: string
          note: string
          source: string
          source_ref: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          business_id: string
          created_at?: string
          created_by?: string | null
          credit_type: string
          entry_type: string
          expires_at?: string | null
          id?: string
          idempotency_key: string
          note?: string
          source: string
          source_ref?: string
        }
        Update: {
          amount_paise?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          credit_type?: string
          entry_type?: string
          expires_at?: string | null
          id?: string
          idempotency_key?: string
          note?: string
          source?: string
          source_ref?: string
        }
        Relationships: []
      }
      promotion_claims: {
        Row: {
          business_id: string | null
          claimant_contact: string
          claimant_key: string
          claimant_name: string
          claimed_at: string
          id: string
          offer_id: string
          redeemed_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          claimant_contact?: string
          claimant_key: string
          claimant_name?: string
          claimed_at?: string
          id?: string
          offer_id: string
          redeemed_at?: string | null
          status?: string
        }
        Update: {
          business_id?: string | null
          claimant_contact?: string
          claimant_key?: string
          claimant_name?: string
          claimed_at?: string
          id?: string
          offer_id?: string
          redeemed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_claims_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_claims_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "promotion_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_events: {
        Row: {
          actor_id: string | null
          business_id: string | null
          created_at: string
          dedupe_key: string | null
          event: string
          id: string
          offer_id: string
          source: string
          visitor_hash: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          business_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          event: string
          id?: string
          offer_id: string
          source?: string
          visitor_hash?: string | null
        }
        Update: {
          actor_id?: string | null
          business_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          event?: string
          id?: string
          offer_id?: string
          source?: string
          visitor_hash?: string | null
        }
        Relationships: []
      }
      promotion_offers: {
        Row: {
          applicable_modules: string[]
          applicable_services: string[]
          assigned_customer: string
          assigned_staff_id: string | null
          batch_id: string | null
          business_id: string | null
          campaign_name: string
          claimed_count: number
          code: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          description: string
          discount_type: string
          discount_value: number
          expires_at: string | null
          id: string
          kind: string
          max_discount_paise: number | null
          max_uses: number | null
          min_purchase_paise: number
          per_customer_limit: number
          scope: string
          stacking_policy: string
          starts_at: string | null
          status: string
          terms: string
          title: string
          updated_at: string
          used_count: number
          visibility: string
        }
        ComputedFields: never
        Insert: {
          applicable_modules?: string[]
          applicable_services?: string[]
          assigned_customer?: string
          assigned_staff_id?: string | null
          batch_id?: string | null
          business_id?: string | null
          campaign_name?: string
          claimed_count?: number
          code: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string
          discount_type?: string
          discount_value?: number
          expires_at?: string | null
          id?: string
          kind?: string
          max_discount_paise?: number | null
          max_uses?: number | null
          min_purchase_paise?: number
          per_customer_limit?: number
          scope?: string
          stacking_policy?: string
          starts_at?: string | null
          status?: string
          terms?: string
          title: string
          updated_at?: string
          used_count?: number
          visibility?: string
        }
        Update: {
          applicable_modules?: string[]
          applicable_services?: string[]
          assigned_customer?: string
          assigned_staff_id?: string | null
          batch_id?: string | null
          business_id?: string | null
          campaign_name?: string
          claimed_count?: number
          code?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          description?: string
          discount_type?: string
          discount_value?: number
          expires_at?: string | null
          id?: string
          kind?: string
          max_discount_paise?: number | null
          max_uses?: number | null
          min_purchase_paise?: number
          per_customer_limit?: number
          scope?: string
          stacking_policy?: string
          starts_at?: string | null
          status?: string
          terms?: string
          title?: string
          updated_at?: string
          used_count?: number
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_offers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_redemptions: {
        Row: {
          business_id: string | null
          created_at: string
          customer_key: string
          discount_paise: number
          final_amount_paise: number
          id: string
          idempotency_key: string | null
          module_key: string
          offer_id: string
          order_amount_paise: number
          redeemed_by: string | null
          reference: string
          reverse_reason: string
          reversed_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          customer_key?: string
          discount_paise?: number
          final_amount_paise?: number
          id?: string
          idempotency_key?: string | null
          module_key?: string
          offer_id: string
          order_amount_paise?: number
          redeemed_by?: string | null
          reference?: string
          reverse_reason?: string
          reversed_at?: string | null
          status?: string
        }
        Update: {
          business_id?: string | null
          created_at?: string
          customer_key?: string
          discount_paise?: number
          final_amount_paise?: number
          id?: string
          idempotency_key?: string | null
          module_key?: string
          offer_id?: string
          order_amount_paise?: number
          redeemed_by?: string | null
          reference?: string
          reverse_reason?: string
          reversed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_redemptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      public_actions: {
        Row: {
          business_id: string
          created_at: string
          id: number
          key_hash: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: never
          key_hash: string
          kind: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: never
          key_hash?: string
          kind?: string
        }
        Relationships: []
      }
      purchase_orders: {
        Row: {
          amount_paid: number
          bill_date: string | null
          bill_number: string
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          expected_date: string | null
          id: string
          items: NonNullable<Json>
          notes: string
          number: string
          received_at: string | null
          status: string
          subtotal: number
          supplier_id: string | null
          tax_total: number
          total: number
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_paid?: number
          bill_date?: string | null
          bill_number?: string
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          expected_date?: string | null
          id?: string
          items?: NonNullable<Json>
          notes?: string
          number?: string
          received_at?: string | null
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax_total?: number
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          amount_paid?: number
          bill_date?: string | null
          bill_number?: string
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          expected_date?: string | null
          id?: string
          items?: NonNullable<Json>
          notes?: string
          number?: string
          received_at?: string | null
          status?: string
          subtotal?: number
          supplier_id?: string | null
          tax_total?: number
          total?: number
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_design_template_versions: {
        Row: {
          category: string
          design: NonNullable<Json>
          design_category: string
          double_sided: boolean
          dpi: number
          height_mm: number
          height_value: number | null
          id: string
          name: string
          orientation: string
          published_at: string
          published_by: string | null
          size_preset: string
          template_id: string
          unit: string
          version: number
          width_mm: number
          width_value: number | null
        }
        ComputedFields: never
        Insert: {
          category: string
          design: NonNullable<Json>
          design_category?: string
          double_sided: boolean
          dpi?: number
          height_mm: number
          height_value?: number | null
          id?: string
          name: string
          orientation: string
          published_at?: string
          published_by?: string | null
          size_preset: string
          template_id: string
          unit?: string
          version: number
          width_mm: number
          width_value?: number | null
        }
        Update: {
          category?: string
          design?: NonNullable<Json>
          design_category?: string
          double_sided?: boolean
          dpi?: number
          height_mm?: number
          height_value?: number | null
          id?: string
          name?: string
          orientation?: string
          published_at?: string
          published_by?: string | null
          size_preset?: string
          template_id?: string
          unit?: string
          version?: number
          width_mm?: number
          width_value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "qr_design_template_versions_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "qr_design_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_design_templates: {
        Row: {
          business_ids: string[]
          category: string
          collection: string
          created_at: string
          created_by: string | null
          description: string
          design: NonNullable<Json>
          design_category: string
          double_sided: boolean
          dpi: number
          featured: boolean
          height_mm: number
          height_value: number | null
          id: string
          industries: string[]
          is_default: boolean
          name: string
          orientation: string
          published_at: string | null
          published_version: number
          size_preset: string
          status: string
          subcategories: string[]
          unit: string
          updated_at: string
          updated_by: string | null
          visibility: string
          width_mm: number
          width_value: number | null
        }
        ComputedFields: never
        Insert: {
          business_ids?: string[]
          category?: string
          collection?: string
          created_at?: string
          created_by?: string | null
          description?: string
          design?: NonNullable<Json>
          design_category?: string
          double_sided?: boolean
          dpi?: number
          featured?: boolean
          height_mm: number
          height_value?: number | null
          id?: string
          industries?: string[]
          is_default?: boolean
          name: string
          orientation?: string
          published_at?: string | null
          published_version?: number
          size_preset?: string
          status?: string
          subcategories?: string[]
          unit?: string
          updated_at?: string
          updated_by?: string | null
          visibility?: string
          width_mm: number
          width_value?: number | null
        }
        Update: {
          business_ids?: string[]
          category?: string
          collection?: string
          created_at?: string
          created_by?: string | null
          description?: string
          design?: NonNullable<Json>
          design_category?: string
          double_sided?: boolean
          dpi?: number
          featured?: boolean
          height_mm?: number
          height_value?: number | null
          id?: string
          industries?: string[]
          is_default?: boolean
          name?: string
          orientation?: string
          published_at?: string | null
          published_version?: number
          size_preset?: string
          status?: string
          subcategories?: string[]
          unit?: string
          updated_at?: string
          updated_by?: string | null
          visibility?: string
          width_mm?: number
          width_value?: number | null
        }
        Relationships: []
      }
      queue_counters: {
        Row: {
          active: boolean
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          prefix: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          prefix?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          prefix?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_counters_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_counters_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      queue_tokens: {
        Row: {
          business_id: string
          called_at: string | null
          counter_id: string
          created_at: string
          created_by: string | null
          display: string
          done_at: string | null
          id: string
          name: string
          phone: string
          served_by: string | null
          status: string
          token_date: string
          token_no: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          called_at?: string | null
          counter_id: string
          created_at?: string
          created_by?: string | null
          display: string
          done_at?: string | null
          id?: string
          name?: string
          phone?: string
          served_by?: string | null
          status?: string
          token_date: string
          token_no: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          called_at?: string | null
          counter_id?: string
          created_at?: string
          created_by?: string | null
          display?: string
          done_at?: string | null
          id?: string
          name?: string
          phone?: string
          served_by?: string | null
          status?: string
          token_date?: string
          token_no?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "queue_tokens_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "queue_tokens_counter_id_fkey"
            columns: ["counter_id"]
            isOneToOne: false
            referencedRelation: "queue_counters"
            referencedColumns: ["id"]
          },
        ]
      }
      quotations: {
        Row: {
          assigned_staff_id: string | null
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string | null
          decided_at: string | null
          decided_comment: string
          decided_name: string
          discount: number
          discount_type: string
          discount_value: number
          id: string
          invoice_id: string | null
          items: NonNullable<Json>
          lead_id: string | null
          notes: string
          number: string
          share_token: string | null
          status: string
          subtotal: number
          tax_total: number
          terms: string
          title: string
          total: number
          updated_at: string
          valid_until: string | null
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_comment?: string
          decided_name?: string
          discount?: number
          discount_type?: string
          discount_value?: number
          id?: string
          invoice_id?: string | null
          items?: NonNullable<Json>
          lead_id?: string | null
          notes?: string
          number?: string
          share_token?: string | null
          status?: string
          subtotal?: number
          tax_total?: number
          terms?: string
          title?: string
          total?: number
          updated_at?: string
          valid_until?: string | null
          viewed_at?: string | null
        }
        Update: {
          assigned_staff_id?: string | null
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string | null
          decided_at?: string | null
          decided_comment?: string
          decided_name?: string
          discount?: number
          discount_type?: string
          discount_value?: number
          id?: string
          invoice_id?: string | null
          items?: NonNullable<Json>
          lead_id?: string | null
          notes?: string
          number?: string
          share_token?: string | null
          status?: string
          subtotal?: number
          tax_total?: number
          terms?: string
          title?: string
          total?: number
          updated_at?: string
          valid_until?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quotations_assigned_staff_id_fkey"
            columns: ["assigned_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quotations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_events: {
        Row: {
          actor: string
          business_id: string
          created_at: string
          details: NonNullable<Json>
          event: string
          id: string
          quotation_id: string
        }
        ComputedFields: never
        Insert: {
          actor?: string
          business_id: string
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: string
          quotation_id: string
        }
        Update: {
          actor?: string
          business_id?: string
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: string
          quotation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quote_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quote_events_quotation_id_fkey"
            columns: ["quotation_id"]
            isOneToOne: false
            referencedRelation: "quotations"
            referencedColumns: ["id"]
          },
        ]
      }
      razorpay_webhook_events: {
        Row: {
          event: string
          id: string
          order_id: string | null
          payment_id: string | null
          processed_at: string | null
          received_at: string
          result: string
        }
        ComputedFields: never
        Insert: {
          event?: string
          id: string
          order_id?: string | null
          payment_id?: string | null
          processed_at?: string | null
          received_at?: string
          result?: string
        }
        Update: {
          event?: string
          id?: string
          order_id?: string | null
          payment_id?: string | null
          processed_at?: string | null
          received_at?: string
          result?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          active: boolean
          affiliate_id: string | null
          business_id: string | null
          code: string
          created_at: string
          group_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          affiliate_id?: string | null
          business_id?: string | null
          code?: string
          created_at?: string
          group_id?: string | null
          id?: string
        }
        Update: {
          active?: boolean
          affiliate_id?: string | null
          business_id?: string | null
          code?: string
          created_at?: string
          group_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_codes_affiliate_id_fkey"
            columns: ["affiliate_id"]
            isOneToOne: false
            referencedRelation: "affiliates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "business_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          business_id: string
          converted_customer_id: string | null
          created_at: string
          created_by: string | null
          id: string
          referred_name: string
          referred_phone: string
          referrer_customer_id: string
          reward_points: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          converted_customer_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          referred_name: string
          referred_phone?: string
          referrer_customer_id: string
          reward_points?: number
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          converted_customer_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          referred_name?: string
          referred_phone?: string
          referrer_customer_id?: string
          reward_points?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_converted_customer_id_fkey"
            columns: ["converted_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_customer_id_fkey"
            columns: ["referrer_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_items: {
        Row: {
          applied_at: string | null
          approved_by: string | null
          audit_id: string | null
          business_id: string
          category: string
          created_at: string
          created_by: string | null
          detail: string
          fix: NonNullable<Json>
          id: string
          severity: string
          source: string
          status: string
          title: string
          updated_at: string
          verified_at: string | null
          verify_note: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          approved_by?: string | null
          audit_id?: string | null
          business_id: string
          category?: string
          created_at?: string
          created_by?: string | null
          detail?: string
          fix?: NonNullable<Json>
          id?: string
          severity?: string
          source?: string
          status?: string
          title: string
          updated_at?: string
          verified_at?: string | null
          verify_note?: string
        }
        Update: {
          applied_at?: string | null
          approved_by?: string | null
          audit_id?: string | null
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string | null
          detail?: string
          fix?: NonNullable<Json>
          id?: string
          severity?: string
          source?: string
          status?: string
          title?: string
          updated_at?: string
          verified_at?: string | null
          verify_note?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_items_audit_id_fkey"
            columns: ["audit_id"]
            isOneToOne: false
            referencedRelation: "seo_audits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "repair_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      resources: {
        Row: {
          active: boolean
          bookable_online: boolean
          branch_id: string | null
          business_id: string
          color: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          name: string
          staff_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          bookable_online?: boolean
          branch_id?: string | null
          business_id: string
          color?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name: string
          staff_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          bookable_online?: boolean
          branch_id?: string | null
          business_id?: string
          color?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          name?: string
          staff_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "resources_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resources_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resources_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_policies: {
        Row: {
          archive_retention_days: number
          auto_expire: boolean
          deleted_retention_days: number
          label: string
          module_key: string
          protect_financial: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          archive_retention_days?: number
          auto_expire?: boolean
          deleted_retention_days?: number
          label: string
          module_key: string
          protect_financial?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          archive_retention_days?: number
          auto_expire?: boolean
          deleted_retention_days?: number
          label?: string
          module_key?: string
          protect_financial?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      retired_bids: {
        Row: {
          bid: string
          retired_at: string
        }
        ComputedFields: never
        Insert: {
          bid: string
          retired_at?: string
        }
        Update: {
          bid?: string
          retired_at?: string
        }
        Relationships: []
      }
      retired_bulk_qr_ids: {
        Row: {
          qr_id: string
          reason: string
          retired_at: string
          retired_by: string | null
        }
        ComputedFields: never
        Insert: {
          qr_id: string
          reason?: string
          retired_at?: string
          retired_by?: string | null
        }
        Update: {
          qr_id?: string
          reason?: string
          retired_at?: string
          retired_by?: string | null
        }
        Relationships: []
      }
      retired_business_ids: {
        Row: {
          id: string
          retired_at: string
        }
        ComputedFields: never
        Insert: {
          id: string
          retired_at?: string
        }
        Update: {
          id?: string
          retired_at?: string
        }
        Relationships: []
      }
      retired_org_ids: {
        Row: {
          public_id: string
          retired_at: string
        }
        ComputedFields: never
        Insert: {
          public_id: string
          retired_at?: string
        }
        Update: {
          public_id?: string
          retired_at?: string
        }
        Relationships: []
      }
      retired_review_qr_sources: {
        Row: {
          business_id: string
          code: string
          retired_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          retired_at?: string
        }
        Update: {
          business_id?: string
          code?: string
          retired_at?: string
        }
        Relationships: []
      }
      retired_smart_codes: {
        Row: {
          batch_id: string | null
          code: string
          kind: string
          purged_at: string
          purged_by: string | null
          visits: number
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          code: string
          kind?: string
          purged_at?: string
          purged_by?: string | null
          visits?: number
        }
        Update: {
          batch_id?: string | null
          code?: string
          kind?: string
          purged_at?: string
          purged_by?: string | null
          visits?: number
        }
        Relationships: []
      }
      review_default_platform: {
        Row: {
          display_name: string
          enabled: boolean
          id: boolean
          note: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          display_name?: string
          enabled?: boolean
          id?: boolean
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          display_name?: string
          enabled?: boolean
          id?: boolean
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      review_drafts: {
        Row: {
          answers: NonNullable<Json>
          approved: boolean
          business_id: string
          checklist: string[]
          client_token: string
          copied: boolean
          created_at: string
          draft: string
          experience: string
          final_text: string
          generation_request_id: string | null
          google_opened: boolean
          id: string
          language: string
          length: string
          location_id: string | null
          location_name: string
          location_note: string
          location_type: string
          rating: number
          services: string[]
          similarity: number | null
          source: string
          staff_name: string
          sub_services: string[]
          tone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          approved?: boolean
          business_id: string
          checklist?: string[]
          client_token?: string
          copied?: boolean
          created_at?: string
          draft?: string
          experience?: string
          final_text?: string
          generation_request_id?: string | null
          google_opened?: boolean
          id?: string
          language?: string
          length?: string
          location_id?: string | null
          location_name?: string
          location_note?: string
          location_type?: string
          rating: number
          services?: string[]
          similarity?: number | null
          source?: string
          staff_name?: string
          sub_services?: string[]
          tone?: string
          updated_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          approved?: boolean
          business_id?: string
          checklist?: string[]
          client_token?: string
          copied?: boolean
          created_at?: string
          draft?: string
          experience?: string
          final_text?: string
          generation_request_id?: string | null
          google_opened?: boolean
          id?: string
          language?: string
          length?: string
          location_id?: string | null
          location_name?: string
          location_note?: string
          location_type?: string
          rating?: number
          services?: string[]
          similarity?: number | null
          source?: string
          staff_name?: string
          sub_services?: string[]
          tone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_drafts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_generation_jobs: {
        Row: {
          ai_request_key: string | null
          business_id: string
          created_at: string
          draft_payload: Json | null
          error: string | null
          input_hash: string
          provider: string
          request_id: string
          result: Json | null
          status: string
          updated_at: string
          user_id: string | null
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          ai_request_key?: string | null
          business_id: string
          created_at?: string
          draft_payload?: Json | null
          error?: string | null
          input_hash: string
          provider?: string
          request_id: string
          result?: Json | null
          status?: string
          updated_at?: string
          user_id?: string | null
          visitor_hash: string
        }
        Update: {
          ai_request_key?: string | null
          business_id?: string
          created_at?: string
          draft_payload?: Json | null
          error?: string | null
          input_hash?: string
          provider?: string
          request_id?: string
          result?: Json | null
          status?: string
          updated_at?: string
          user_id?: string | null
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_generation_jobs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_inbox: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          business_id: string
          created_at: string
          created_by: string | null
          escalated: boolean
          external_id: string | null
          id: string
          notes: string
          posted_at: string | null
          publish_error: string
          published_via: string
          rating: number
          reply_status: string
          reply_text: string
          review_date: string
          review_language: string
          review_text: string
          reviewer_name: string
          service_mentioned: string
          source: string
          staff_mentioned: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          escalated?: boolean
          external_id?: string | null
          id?: string
          notes?: string
          posted_at?: string | null
          publish_error?: string
          published_via?: string
          rating: number
          reply_status?: string
          reply_text?: string
          review_date?: string
          review_language?: string
          review_text?: string
          reviewer_name?: string
          service_mentioned?: string
          source?: string
          staff_mentioned?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          escalated?: boolean
          external_id?: string | null
          id?: string
          notes?: string
          posted_at?: string | null
          publish_error?: string
          published_via?: string
          rating?: number
          reply_status?: string
          reply_text?: string
          review_date?: string
          review_language?: string
          review_text?: string
          reviewer_name?: string
          service_mentioned?: string
          source?: string
          staff_mentioned?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_inbox_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_invitations: {
        Row: {
          business_id: string
          channel: string
          consent: boolean
          consent_at: string | null
          created_at: string
          created_by: string | null
          handoff_opened_at: string | null
          id: string
          language: string
          message: string
          recipient: string
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          channel: string
          consent?: boolean
          consent_at?: string | null
          created_at?: string
          created_by?: string | null
          handoff_opened_at?: string | null
          id?: string
          language?: string
          message: string
          recipient?: string
          status?: string
        }
        Update: {
          business_id?: string
          channel?: string
          consent?: boolean
          consent_at?: string | null
          created_at?: string
          created_by?: string | null
          handoff_opened_at?: string | null
          id?: string
          language?: string
          message?: string
          recipient?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_invitations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_journeys: {
        Row: {
          business_id: string
          config: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          config?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          business_id?: string
          config?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_journeys_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_platforms: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          direct_review_url: string
          display_label: string
          enabled: boolean
          external_ref: string
          external_title: string
          id: string
          is_custom: boolean
          is_default: boolean
          last_synced_at: string | null
          name: string
          platform_key: string
          profile_url: string
          sort_order: number
          sync_error: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          direct_review_url?: string
          display_label?: string
          enabled?: boolean
          external_ref?: string
          external_title?: string
          id?: string
          is_custom?: boolean
          is_default?: boolean
          last_synced_at?: string | null
          name: string
          platform_key: string
          profile_url?: string
          sort_order?: number
          sync_error?: string
          updated_at?: string
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          direct_review_url?: string
          display_label?: string
          enabled?: boolean
          external_ref?: string
          external_title?: string
          id?: string
          is_custom?: boolean
          is_default?: boolean
          last_synced_at?: string | null
          name?: string
          platform_key?: string
          profile_url?: string
          sort_order?: number
          sync_error?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_platforms_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_platforms_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      review_qr_codes: {
        Row: {
          active: boolean
          active_before_delete: boolean | null
          archived_at: string | null
          auto: boolean
          business_id: string
          code: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          destination_id: string | null
          id: string
          kind: string
          label: string
          location_id: string | null
          location_name: string
          public_id: string
          purpose: string
          recovery_until: string | null
          removed_with_location: boolean
          replace_reason: string
          replaced_at: string | null
          replaced_by: string | null
          staff_member_id: string | null
          team_member_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          active_before_delete?: boolean | null
          archived_at?: string | null
          auto?: boolean
          business_id: string
          code: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          destination_id?: string | null
          id?: string
          kind: string
          label: string
          location_id?: string | null
          location_name?: string
          public_id?: string
          purpose?: string
          recovery_until?: string | null
          removed_with_location?: boolean
          replace_reason?: string
          replaced_at?: string | null
          replaced_by?: string | null
          staff_member_id?: string | null
          team_member_id?: string | null
        }
        Update: {
          active?: boolean
          active_before_delete?: boolean | null
          archived_at?: string | null
          auto?: boolean
          business_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          destination_id?: string | null
          id?: string
          kind?: string
          label?: string
          location_id?: string | null
          location_name?: string
          public_id?: string
          purpose?: string
          recovery_until?: string | null
          removed_with_location?: boolean
          replace_reason?: string
          replaced_at?: string | null
          replaced_by?: string | null
          staff_member_id?: string | null
          team_member_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "review_qr_codes_destination_id_fkey"
            columns: ["destination_id"]
            isOneToOne: false
            referencedRelation: "review_platforms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_qr_codes_staff_member_id_fkey"
            columns: ["staff_member_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_qr_codes_team_member_id_fkey"
            columns: ["team_member_id"]
            isOneToOne: false
            referencedRelation: "business_team"
            referencedColumns: ["id"]
          },
        ]
      }
      review_qr_retention_settings: {
        Row: {
          id: boolean
          retention_days: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      review_response_history: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          kind: string
          language: string
          length: string
          response_text: string
          review_id: string
          tone: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          language?: string
          length?: string
          response_text?: string
          review_id: string
          tone?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          language?: string
          length?: string
          response_text?: string
          review_id?: string
          tone?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_response_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_response_history_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "review_inbox"
            referencedColumns: ["id"]
          },
        ]
      }
      room_reservations: {
        Row: {
          business_id: string
          check_in: string
          check_out: string
          created_at: string
          guest_email: string
          guest_name: string
          guest_phone: string
          guests: number
          id: string
          note: string
          rate: number
          room_type_id: string
          rooms: number
          source: string
          status: string
          total: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          check_in: string
          check_out: string
          created_at?: string
          guest_email?: string
          guest_name: string
          guest_phone?: string
          guests?: number
          id?: string
          note?: string
          rate?: number
          room_type_id: string
          rooms?: number
          source?: string
          status?: string
          total?: never
          updated_at?: string
        }
        Update: {
          business_id?: string
          check_in?: string
          check_out?: string
          created_at?: string
          guest_email?: string
          guest_name?: string
          guest_phone?: string
          guests?: number
          id?: string
          note?: string
          rate?: number
          room_type_id?: string
          rooms?: number
          source?: string
          status?: string
          total?: never
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_reservations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_reservations_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      room_types: {
        Row: {
          base_rate: number
          business_id: string
          capacity: number
          created_at: string
          description: string
          id: string
          is_active: boolean
          name: string
          position: number
          rooms_count: number
        }
        ComputedFields: never
        Insert: {
          base_rate?: number
          business_id: string
          capacity?: number
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name: string
          position?: number
          rooms_count?: number
        }
        Update: {
          base_rate?: number
          business_id?: string
          capacity?: number
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          rooms_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "room_types_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_targets: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          id: string
          month: string
          staff_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          id?: string
          month: string
          staff_id?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          id?: string
          month?: string
          staff_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_targets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_targets_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_reports: {
        Row: {
          business_id: string
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          last_sent_at: string | null
          name: string
          schedule: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          last_sent_at?: string | null
          name: string
          schedule?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          last_sent_at?: string | null
          name?: string
          schedule?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_reports_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_audits: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          error: string
          findings: NonNullable<Json>
          id: string
          pages_checked: number
          score: number | null
          status: string
          summary: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          error?: string
          findings?: NonNullable<Json>
          id?: string
          pages_checked?: number
          score?: number | null
          status?: string
          summary?: string
          updated_at?: string
          url: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          error?: string
          findings?: NonNullable<Json>
          id?: string
          pages_checked?: number
          score?: number | null
          status?: string
          summary?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "seo_audits_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_keywords: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          intent: string
          keyword: string
          keyword_role: string
          language: string
          location: string
          location_type: string
          notes: string
          priority: string
          service: string
          source: string
          tracked: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          intent?: string
          keyword: string
          keyword_role?: string
          language?: string
          location?: string
          location_type?: string
          notes?: string
          priority?: string
          service?: string
          source?: string
          tracked?: boolean
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          intent?: string
          keyword?: string
          keyword_role?: string
          language?: string
          location?: string
          location_type?: string
          notes?: string
          priority?: string
          service?: string
          source?: string
          tracked?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seo_keywords_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      service_order_messages: {
        Row: {
          author_kind: string
          body: string
          created_at: string
          created_by: string | null
          id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          author_kind: string
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          order_id: string
        }
        Update: {
          author_kind?: string
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_order_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "service_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      service_orders: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          delivery_note: string
          id: string
          links: string[]
          milestones: NonNullable<Json>
          number: string
          package_id: string | null
          quoted_price: number | null
          rating: number | null
          requirements: string
          review: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          delivery_note?: string
          id?: string
          links?: string[]
          milestones?: NonNullable<Json>
          number?: string
          package_id?: string | null
          quoted_price?: number | null
          rating?: number | null
          requirements?: string
          review?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          delivery_note?: string
          id?: string
          links?: string[]
          milestones?: NonNullable<Json>
          number?: string
          package_id?: string | null
          quoted_price?: number | null
          rating?: number | null
          requirements?: string
          review?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_orders_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "service_packages"
            referencedColumns: ["id"]
          },
        ]
      }
      service_packages: {
        Row: {
          active: boolean
          category: string
          created_at: string
          deliverables: string[]
          delivery_days: number
          description: string
          id: string
          name: string
          position: number
          price_from: number
          provider_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          created_at?: string
          deliverables?: string[]
          delivery_days?: number
          description?: string
          id?: string
          name: string
          position?: number
          price_from?: number
          provider_name?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          category?: string
          created_at?: string
          deliverables?: string[]
          delivery_days?: number
          description?: string
          id?: string
          name?: string
          position?: number
          price_from?: number
          provider_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      shifts: {
        Row: {
          branch_id: string | null
          business_id: string
          created_at: string
          end_time: string
          grace_minutes: number
          id: string
          is_active: boolean
          name: string
          start_time: string
          updated_at: string
          weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          branch_id?: string | null
          business_id: string
          created_at?: string
          end_time: string
          grace_minutes?: number
          id?: string
          is_active?: boolean
          name: string
          start_time: string
          updated_at?: string
          weekdays?: number[]
        }
        Update: {
          branch_id?: string | null
          business_id?: string
          created_at?: string
          end_time?: string
          grace_minutes?: number
          id?: string
          is_active?: boolean
          name?: string
          start_time?: string
          updated_at?: string
          weekdays?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "shifts_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_orders: {
        Row: {
          address: string
          business_id: string
          created_at: string
          created_by: string | null
          customer_id: string | null
          customer_name: string
          discount: number
          email: string
          fulfilment: string
          id: string
          items: NonNullable<Json>
          notes: string
          number: string
          payment_method: string
          payment_status: string
          phone: string
          status: string
          stock_taken: boolean
          subtotal: number
          tax_total: number
          total: number
          updated_at: string
          voucher_code: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          business_id: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name: string
          discount?: number
          email?: string
          fulfilment?: string
          id?: string
          items?: NonNullable<Json>
          notes?: string
          number?: string
          payment_method?: string
          payment_status?: string
          phone?: string
          status?: string
          stock_taken?: boolean
          subtotal?: number
          tax_total?: number
          total?: number
          updated_at?: string
          voucher_code?: string
        }
        Update: {
          address?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          customer_name?: string
          discount?: number
          email?: string
          fulfilment?: string
          id?: string
          items?: NonNullable<Json>
          notes?: string
          number?: string
          payment_method?: string
          payment_status?: string
          phone?: string
          status?: string
          stock_taken?: boolean
          subtotal?: number
          tax_total?: number
          total?: number
          updated_at?: string
          voucher_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_orders_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_settings: {
        Row: {
          accept_cod: boolean
          allow_orders: boolean
          allow_pickup: boolean
          business_id: string
          cover_url: string
          delivery_note: string
          description: string
          enabled: boolean
          min_order: number
          seo_description: string
          seo_title: string
          shop_name: string
          updated_at: string
          whatsapp_enquiry: boolean
        }
        ComputedFields: never
        Insert: {
          accept_cod?: boolean
          allow_orders?: boolean
          allow_pickup?: boolean
          business_id: string
          cover_url?: string
          delivery_note?: string
          description?: string
          enabled?: boolean
          min_order?: number
          seo_description?: string
          seo_title?: string
          shop_name?: string
          updated_at?: string
          whatsapp_enquiry?: boolean
        }
        Update: {
          accept_cod?: boolean
          allow_orders?: boolean
          allow_pickup?: boolean
          business_id?: string
          cover_url?: string
          delivery_note?: string
          description?: string
          enabled?: boolean
          min_order?: number
          seo_description?: string
          seo_title?: string
          shop_name?: string
          updated_at?: string
          whatsapp_enquiry?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "shop_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_batches: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          name: string
          notes: string
          paused_at: string | null
          paused_by: string | null
          paused_code_ids: string[]
          product_type: string
          quantity: number
          revoke_reason: string
          revoked_at: string | null
          revoked_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name: string
          notes?: string
          paused_at?: string | null
          paused_by?: string | null
          paused_code_ids?: string[]
          product_type?: string
          quantity: number
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name?: string
          notes?: string
          paused_at?: string | null
          paused_by?: string | null
          paused_code_ids?: string[]
          product_type?: string
          quantity?: number
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: []
      }
      smart_code_history: {
        Row: {
          action: string
          actor_id: string | null
          code_id: string
          created_at: string
          details: NonNullable<Json>
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          code_id: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          code_id?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
        }
        Relationships: []
      }
      smart_codes: {
        Row: {
          activate_at: string | null
          activated_at: string | null
          batch_id: string | null
          branch_id: string | null
          business_id: string | null
          campaign: string
          code: string
          created_at: string
          custom_url: string
          deleted_at: string | null
          deleted_by: string | null
          destination_kind: string
          expires_at: string | null
          id: string
          kind: string
          label: string
          landing_slug: string
          printed_at: string | null
          remove_reason: string
          removed_at: string | null
          removed_by: string | null
          removed_mode: string | null
          replaced_by: string | null
          retired_at: string | null
          staff_id: string | null
          status: Database["public"]["Enums"]["smart_code_status"]
          status_before_remove:
            | Database["public"]["Enums"]["smart_code_status"]
            | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activate_at?: string | null
          activated_at?: string | null
          batch_id?: string | null
          branch_id?: string | null
          business_id?: string | null
          campaign?: string
          code: string
          created_at?: string
          custom_url?: string
          deleted_at?: string | null
          deleted_by?: string | null
          destination_kind?: string
          expires_at?: string | null
          id?: string
          kind?: string
          label?: string
          landing_slug?: string
          printed_at?: string | null
          remove_reason?: string
          removed_at?: string | null
          removed_by?: string | null
          removed_mode?: string | null
          replaced_by?: string | null
          retired_at?: string | null
          staff_id?: string | null
          status?: Database["public"]["Enums"]["smart_code_status"]
          status_before_remove?:
            | Database["public"]["Enums"]["smart_code_status"]
            | null
          updated_at?: string
        }
        Update: {
          activate_at?: string | null
          activated_at?: string | null
          batch_id?: string | null
          branch_id?: string | null
          business_id?: string | null
          campaign?: string
          code?: string
          created_at?: string
          custom_url?: string
          deleted_at?: string | null
          deleted_by?: string | null
          destination_kind?: string
          expires_at?: string | null
          id?: string
          kind?: string
          label?: string
          landing_slug?: string
          printed_at?: string | null
          remove_reason?: string
          removed_at?: string | null
          removed_by?: string | null
          removed_mode?: string | null
          replaced_by?: string | null
          retired_at?: string | null
          staff_id?: string | null
          status?: Database["public"]["Enums"]["smart_code_status"]
          status_before_remove?:
            | Database["public"]["Enums"]["smart_code_status"]
            | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_codes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "smart_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_codes_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_codes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_codes_replaced_by_fkey"
            columns: ["replaced_by"]
            isOneToOne: false
            referencedRelation: "smart_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_codes_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_connect_settings: {
        Row: {
          base_url: string
          id: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_url?: string
          id?: boolean
          updated_at?: string
        }
        Update: {
          base_url?: string
          id?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      smart_scan_events: {
        Row: {
          business_id: string | null
          code_id: string
          created_at: string
          id: number
          resolved: boolean
          via: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          code_id: string
          created_at?: string
          id?: never
          resolved: boolean
          via: string
        }
        Update: {
          business_id?: string | null
          code_id?: string
          created_at?: string
          id?: never
          resolved?: boolean
          via?: string
        }
        Relationships: []
      }
      staff_advances: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          created_by: string | null
          given_on: string
          id: string
          kind: string
          monthly_deduction: number
          note: string
          recovered: number
          staff_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          created_by?: string | null
          given_on?: string
          id?: string
          kind?: string
          monthly_deduction?: number
          note?: string
          recovered?: number
          staff_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          created_by?: string | null
          given_on?: string
          id?: string
          kind?: string
          monthly_deduction?: number
          note?: string
          recovered?: number
          staff_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_advances_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_advances_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_announcement_reads: {
        Row: {
          acknowledged_at: string | null
          announcement_id: string
          read_at: string
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          announcement_id: string
          read_at?: string
          staff_id: string
        }
        Update: {
          acknowledged_at?: string | null
          announcement_id?: string
          read_at?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "staff_announcements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_announcement_reads_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_announcements: {
        Row: {
          body: string
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          publish_at: string
          require_ack: boolean
          title: string
          urgent: boolean
        }
        ComputedFields: never
        Insert: {
          body?: string
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          publish_at?: string
          require_ack?: boolean
          title: string
          urgent?: boolean
        }
        Update: {
          body?: string
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          publish_at?: string
          require_ack?: boolean
          title?: string
          urgent?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "staff_announcements_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_announcements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_appreciations: {
        Row: {
          ai_polished: boolean
          branch_id: string | null
          branch_name: string
          business_id: string
          communication: number | null
          contact_consent: boolean
          created_at: string
          customer_email: string
          customer_name: string
          customer_phone: string
          department_id: string | null
          department_name: string
          designation: string
          experience_id: string
          helpfulness: number | null
          id: string
          internal_note: string
          is_primary: boolean
          job_title: string
          message: string
          moderated_at: string | null
          moderated_by: string | null
          moderation_reason: string
          professionalism: number | null
          qr_code: string
          qr_code_id: string | null
          rating: number
          satisfaction: number | null
          service_comment: string
          service_quality: number | null
          service_reference: string
          share_consent: boolean
          staff_behavior: number | null
          staff_id: string | null
          staff_name: string
          status: string
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          ai_polished?: boolean
          branch_id?: string | null
          branch_name?: string
          business_id: string
          communication?: number | null
          contact_consent?: boolean
          created_at?: string
          customer_email?: string
          customer_name?: string
          customer_phone?: string
          department_id?: string | null
          department_name?: string
          designation?: string
          experience_id: string
          helpfulness?: number | null
          id?: string
          internal_note?: string
          is_primary?: boolean
          job_title?: string
          message?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_reason?: string
          professionalism?: number | null
          qr_code?: string
          qr_code_id?: string | null
          rating: number
          satisfaction?: number | null
          service_comment?: string
          service_quality?: number | null
          service_reference?: string
          share_consent?: boolean
          staff_behavior?: number | null
          staff_id?: string | null
          staff_name?: string
          status?: string
          visitor_hash?: string
        }
        Update: {
          ai_polished?: boolean
          branch_id?: string | null
          branch_name?: string
          business_id?: string
          communication?: number | null
          contact_consent?: boolean
          created_at?: string
          customer_email?: string
          customer_name?: string
          customer_phone?: string
          department_id?: string | null
          department_name?: string
          designation?: string
          experience_id?: string
          helpfulness?: number | null
          id?: string
          internal_note?: string
          is_primary?: boolean
          job_title?: string
          message?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_reason?: string
          professionalism?: number | null
          qr_code?: string
          qr_code_id?: string | null
          rating?: number
          satisfaction?: number | null
          service_comment?: string
          service_quality?: number | null
          service_reference?: string
          share_consent?: boolean
          staff_behavior?: number | null
          staff_id?: string | null
          staff_name?: string
          status?: string
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_appreciations_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_appreciations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_appreciations_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_appreciations_qr_code_id_fkey"
            columns: ["qr_code_id"]
            isOneToOne: false
            referencedRelation: "staff_qr_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_appreciations_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_awards: {
        Row: {
          award_type: string
          awarded_by: string | null
          business_id: string
          created_at: string
          designation: string
          id: string
          period_label: string
          points: number
          reason: string
          staff_id: string
          staff_name: string
          title: string
        }
        ComputedFields: never
        Insert: {
          award_type: string
          awarded_by?: string | null
          business_id: string
          created_at?: string
          designation?: string
          id?: string
          period_label?: string
          points?: number
          reason: string
          staff_id: string
          staff_name?: string
          title?: string
        }
        Update: {
          award_type?: string
          awarded_by?: string | null
          business_id?: string
          created_at?: string
          designation?: string
          id?: string
          period_label?: string
          points?: number
          reason?: string
          staff_id?: string
          staff_name?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_awards_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_awards_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_documents: {
        Row: {
          business_id: string
          category: string
          created_at: string
          expires_on: string | null
          file_name: string
          file_path: string
          id: string
          mime_type: string
          notes: string
          size_bytes: number
          staff_id: string
          title: string
          updated_at: string
          uploaded_by: string | null
          visible_to_staff: boolean
        }
        ComputedFields: never
        Insert: {
          business_id: string
          category?: string
          created_at?: string
          expires_on?: string | null
          file_name?: string
          file_path: string
          id?: string
          mime_type?: string
          notes?: string
          size_bytes?: number
          staff_id: string
          title: string
          updated_at?: string
          uploaded_by?: string | null
          visible_to_staff?: boolean
        }
        Update: {
          business_id?: string
          category?: string
          created_at?: string
          expires_on?: string | null
          file_name?: string
          file_path?: string
          id?: string
          mime_type?: string
          notes?: string
          size_bytes?: number
          staff_id?: string
          title?: string
          updated_at?: string
          uploaded_by?: string | null
          visible_to_staff?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "staff_documents_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_documents_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          department_id: string | null
          email: string
          expires_at: string
          full_name: string
          id: string
          job_title: string
          role_id: string | null
          status: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          email: string
          expires_at?: string
          full_name: string
          id?: string
          job_title?: string
          role_id?: string | null
          status?: string
          token?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          department_id?: string | null
          email?: string
          expires_at?: string
          full_name?: string
          id?: string
          job_title?: string
          role_id?: string | null
          status?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_invitations_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invitations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invitations_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invitations_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "business_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_members: {
        Row: {
          access_expires_at: string | null
          appreciation_code: string
          appreciation_enabled: boolean
          archived_at: string | null
          branch_id: string | null
          business_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          deletion_reference_id: string | null
          department_id: string | null
          designation: string
          display_name: string
          email: string
          employee_code: string
          full_name: string
          id: string
          job_title: string
          joined_on: string | null
          login_created_here: boolean
          login_email: string
          login_mobile: string
          must_change_password: boolean
          phone: string
          photo_url: string
          recovery_until: string | null
          reports_to: string | null
          role_id: string | null
          setup_name_key: string | null
          shift_id: string | null
          show_photo: boolean
          status: string
          team_member_id: string | null
          team_name: string
          temp_password_expires_at: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          access_expires_at?: string | null
          appreciation_code?: string
          appreciation_enabled?: boolean
          archived_at?: string | null
          branch_id?: string | null
          business_id: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          department_id?: string | null
          designation?: string
          display_name?: string
          email?: string
          employee_code?: string
          full_name: string
          id?: string
          job_title?: string
          joined_on?: string | null
          login_created_here?: boolean
          login_email?: string
          login_mobile?: string
          must_change_password?: boolean
          phone?: string
          photo_url?: string
          recovery_until?: string | null
          reports_to?: string | null
          role_id?: string | null
          setup_name_key?: string | null
          shift_id?: string | null
          show_photo?: boolean
          status?: string
          team_member_id?: string | null
          team_name?: string
          temp_password_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          access_expires_at?: string | null
          appreciation_code?: string
          appreciation_enabled?: boolean
          archived_at?: string | null
          branch_id?: string | null
          business_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          deletion_reference_id?: string | null
          department_id?: string | null
          designation?: string
          display_name?: string
          email?: string
          employee_code?: string
          full_name?: string
          id?: string
          job_title?: string
          joined_on?: string | null
          login_created_here?: boolean
          login_email?: string
          login_mobile?: string
          must_change_password?: boolean
          phone?: string
          photo_url?: string
          recovery_until?: string | null
          reports_to?: string | null
          role_id?: string | null
          setup_name_key?: string | null
          shift_id?: string | null
          show_photo?: boolean
          status?: string
          team_member_id?: string | null
          team_name?: string
          temp_password_expires_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_members_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_reports_to_fkey"
            columns: ["reports_to"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "business_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_members_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_pay_profiles: {
        Row: {
          allowances: NonNullable<Json>
          base_amount: number
          business_id: string
          deductions: NonNullable<Json>
          overtime_rate: number
          pay_type: string
          staff_id: string
          standard_hours: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowances?: NonNullable<Json>
          base_amount?: number
          business_id: string
          deductions?: NonNullable<Json>
          overtime_rate?: number
          pay_type?: string
          staff_id: string
          standard_hours?: number
          updated_at?: string
        }
        Update: {
          allowances?: NonNullable<Json>
          base_amount?: number
          business_id?: string
          deductions?: NonNullable<Json>
          overtime_rate?: number
          pay_type?: string
          staff_id?: string
          standard_hours?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_pay_profiles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_pay_profiles_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_qr_codes: {
        Row: {
          business_id: string
          code: string
          created_at: string
          created_by: string | null
          id: string
          retired_at: string | null
          retired_by: string | null
          staff_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          retired_at?: string | null
          retired_by?: string | null
          staff_id?: string | null
          status?: string
        }
        Update: {
          business_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          retired_at?: string | null
          retired_by?: string | null
          staff_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_qr_codes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_qr_codes_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_task_comments: {
        Row: {
          author_id: string
          author_name: string
          body: string
          created_at: string
          id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string
          author_name?: string
          body: string
          created_at?: string
          id?: string
          task_id: string
        }
        Update: {
          author_id?: string
          author_name?: string
          body?: string
          created_at?: string
          id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "staff_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_tasks: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          assigned_to: string | null
          branch_id: string | null
          business_id: string
          category: string
          checklist: NonNullable<Json>
          completed_at: string | null
          created_at: string
          created_by: string | null
          details: string
          due_date: string | null
          id: string
          needs_approval: boolean
          priority: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          assigned_to?: string | null
          branch_id?: string | null
          business_id: string
          category?: string
          checklist?: NonNullable<Json>
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          details?: string
          due_date?: string | null
          id?: string
          needs_approval?: boolean
          priority?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          assigned_to?: string | null
          branch_id?: string | null
          business_id?: string
          category?: string
          checklist?: NonNullable<Json>
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          details?: string
          due_date?: string | null
          id?: string
          needs_approval?: boolean
          priority?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_tasks_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_tasks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          batch: string
          business_id: string
          created_at: string
          created_by: string | null
          expiry_date: string | null
          id: string
          kind: string
          note: string
          product_id: string
          qty: number
          reference: string
          unit_cost: number | null
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch?: string
          business_id: string
          created_at?: string
          created_by?: string | null
          expiry_date?: string | null
          id?: string
          kind: string
          note?: string
          product_id: string
          qty: number
          reference?: string
          unit_cost?: number | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          batch?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          expiry_date?: string | null
          id?: string
          kind?: string
          note?: string
          product_id?: string
          qty?: number
          reference?: string
          unit_cost?: number | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_ai_requests: {
        Row: {
          business_id: string
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      studio_packages: {
        Row: {
          business_id: string
          created_at: string
          deliverables: string
          description: string
          hours: number
          id: string
          is_active: boolean
          name: string
          position: number
          price: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          deliverables?: string
          description?: string
          hours?: number
          id?: string
          is_active?: boolean
          name: string
          position?: number
          price?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          deliverables?: string
          description?: string
          hours?: number
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          price?: number
        }
        Relationships: [
          {
            foreignKeyName: "studio_packages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_payments: {
        Row: {
          amount: number
          business_id: string
          created_at: string
          id: string
          method: string
          note: string
          paid_on: string
          shoot_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          business_id: string
          created_at?: string
          id?: string
          method?: string
          note?: string
          paid_on?: string
          shoot_id: string
        }
        Update: {
          amount?: number
          business_id?: string
          created_at?: string
          id?: string
          method?: string
          note?: string
          paid_on?: string
          shoot_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_payments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_payments_shoot_id_fkey"
            columns: ["shoot_id"]
            isOneToOne: false
            referencedRelation: "studio_shoots"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_shoots: {
        Row: {
          amount_total: number
          business_id: string
          client_email: string
          client_name: string
          client_phone: string
          created_at: string
          gallery_shared: boolean
          gallery_token: string
          gallery_url: string
          id: string
          location: string
          notes: string
          package_id: string | null
          shoot_date: string | null
          shoot_time: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_total?: number
          business_id: string
          client_email?: string
          client_name: string
          client_phone?: string
          created_at?: string
          gallery_shared?: boolean
          gallery_token?: string
          gallery_url?: string
          id?: string
          location?: string
          notes?: string
          package_id?: string | null
          shoot_date?: string | null
          shoot_time?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          amount_total?: number
          business_id?: string
          client_email?: string
          client_name?: string
          client_phone?: string
          created_at?: string
          gallery_shared?: boolean
          gallery_token?: string
          gallery_url?: string
          id?: string
          location?: string
          notes?: string
          package_id?: string | null
          shoot_date?: string | null
          shoot_time?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "studio_shoots_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "studio_shoots_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "studio_packages"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_history: {
        Row: {
          action: string
          actor_id: string | null
          business_id: string
          created_at: string
          details: NonNullable<Json>
          id: string
          plan_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          business_id: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          plan_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          business_id?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          plan_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_history_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_history_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_payments: {
        Row: {
          amount_paise: number
          business_id: string
          business_name: string
          change_kind: string
          coupon_id: string | null
          created_at: string
          created_by: string | null
          credit_paise: number
          currency: string
          discount_paise: number
          failure_reason: string
          fee_paise: number | null
          from_plan_id: string | null
          gross_paise: number | null
          id: string
          idempotency_key: string | null
          method: string | null
          months: number
          paid_at: string | null
          period_end: string | null
          period_start: string | null
          plan_id: string
          referral_discount_paise: number
          refunded_paise: number
          rzp_order_id: string | null
          rzp_payment_id: string | null
          status: string
          tax_paise: number | null
          updated_at: string
          wallet_paise: number
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          business_id: string
          business_name?: string
          change_kind?: string
          coupon_id?: string | null
          created_at?: string
          created_by?: string | null
          credit_paise?: number
          currency?: string
          discount_paise?: number
          failure_reason?: string
          fee_paise?: number | null
          from_plan_id?: string | null
          gross_paise?: number | null
          id?: string
          idempotency_key?: string | null
          method?: string | null
          months: number
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          plan_id: string
          referral_discount_paise?: number
          refunded_paise?: number
          rzp_order_id?: string | null
          rzp_payment_id?: string | null
          status?: string
          tax_paise?: number | null
          updated_at?: string
          wallet_paise?: number
        }
        Update: {
          amount_paise?: number
          business_id?: string
          business_name?: string
          change_kind?: string
          coupon_id?: string | null
          created_at?: string
          created_by?: string | null
          credit_paise?: number
          currency?: string
          discount_paise?: number
          failure_reason?: string
          fee_paise?: number | null
          from_plan_id?: string | null
          gross_paise?: number | null
          id?: string
          idempotency_key?: string | null
          method?: string | null
          months?: number
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          plan_id?: string
          referral_discount_paise?: number
          refunded_paise?: number
          rzp_order_id?: string | null
          rzp_payment_id?: string | null
          status?: string
          tax_paise?: number | null
          updated_at?: string
          wallet_paise?: number
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payments_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payments_from_plan_id_fkey"
            columns: ["from_plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payments_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_plan_changes: {
        Row: {
          business_id: string
          created_at: string
          effective_at: string | null
          from_plan: string
          id: string
          kind: string
          requested_by: string | null
          resolved_at: string | null
          resolved_by: string | null
          resolved_payment_id: string | null
          status: string
          to_plan: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          effective_at?: string | null
          from_plan: string
          id?: string
          kind?: string
          requested_by?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_payment_id?: string | null
          status?: string
          to_plan: string
        }
        Update: {
          business_id?: string
          created_at?: string
          effective_at?: string | null
          from_plan?: string
          id?: string
          kind?: string
          requested_by?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_payment_id?: string | null
          status?: string
          to_plan?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_plan_changes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plan_changes_from_plan_fkey"
            columns: ["from_plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plan_changes_to_plan_fkey"
            columns: ["to_plan"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          active: boolean
          address: string
          business_id: string
          contact_person: string
          created_at: string
          created_by: string | null
          email: string
          gstin: string
          id: string
          name: string
          notes: string
          payment_terms: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string
          business_id: string
          contact_person?: string
          created_at?: string
          created_by?: string | null
          email?: string
          gstin?: string
          id?: string
          name: string
          notes?: string
          payment_terms?: string
          phone?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          business_id?: string
          contact_person?: string
          created_at?: string
          created_by?: string | null
          email?: string
          gstin?: string
          id?: string
          name?: string
          notes?: string
          payment_terms?: string
          phone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppliers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      support_settings: {
        Row: {
          business_id: string
          portal_enabled: boolean
          sla_high_hours: number
          sla_low_hours: number
          sla_normal_hours: number
          sla_urgent_hours: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          portal_enabled?: boolean
          sla_high_hours?: number
          sla_low_hours?: number
          sla_normal_hours?: number
          sla_urgent_hours?: number
          updated_at?: string
        }
        Update: {
          business_id?: string
          portal_enabled?: boolean
          sla_high_hours?: number
          sla_low_hours?: number
          sla_normal_hours?: number
          sla_urgent_hours?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assignee_staff_id: string | null
          business_id: string
          channel: string
          created_at: string
          created_by: string | null
          csat: number | null
          csat_comment: string
          custom: NonNullable<Json>
          customer_id: string | null
          description: string
          due_at: string | null
          email: string
          first_response_at: string | null
          id: string
          name: string
          number: string
          phone: string
          portal_token: string
          priority: string
          resolved_at: string | null
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee_staff_id?: string | null
          business_id: string
          channel?: string
          created_at?: string
          created_by?: string | null
          csat?: number | null
          csat_comment?: string
          custom?: NonNullable<Json>
          customer_id?: string | null
          description?: string
          due_at?: string | null
          email?: string
          first_response_at?: string | null
          id?: string
          name: string
          number?: string
          phone?: string
          portal_token?: string
          priority?: string
          resolved_at?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          assignee_staff_id?: string | null
          business_id?: string
          channel?: string
          created_at?: string
          created_by?: string | null
          csat?: number | null
          csat_comment?: string
          custom?: NonNullable<Json>
          customer_id?: string | null
          description?: string
          due_at?: string | null
          email?: string
          first_response_at?: string | null
          id?: string
          name?: string
          number?: string
          phone?: string
          portal_token?: string
          priority?: string
          resolved_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assignee_staff_id_fkey"
            columns: ["assignee_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      svg_icon_assets: {
        Row: {
          ai_model: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          entity_key: string | null
          entity_type: string | null
          icon_key: string
          id: string
          industry: string | null
          label: string
          mapped_targets: string[]
          source: string
          status: string
          style: string
          svg_markup: string
          updated_at: string
          validation_note: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          ai_model?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          entity_key?: string | null
          entity_type?: string | null
          icon_key: string
          id?: string
          industry?: string | null
          label: string
          mapped_targets?: string[]
          source?: string
          status?: string
          style?: string
          svg_markup: string
          updated_at?: string
          validation_note?: string | null
          version?: number
        }
        Update: {
          ai_model?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          entity_key?: string | null
          entity_type?: string | null
          icon_key?: string
          id?: string
          industry?: string | null
          label?: string
          mapped_targets?: string[]
          source?: string
          status?: string
          style?: string
          svg_markup?: string
          updated_at?: string
          validation_note?: string | null
          version?: number
        }
        Relationships: []
      }
      svg_icon_versions: {
        Row: {
          ai_model: string | null
          created_at: string
          created_by: string | null
          icon_key: string
          id: string
          label: string | null
          source: string | null
          svg_markup: string
          version: number
        }
        ComputedFields: never
        Insert: {
          ai_model?: string | null
          created_at?: string
          created_by?: string | null
          icon_key: string
          id?: string
          label?: string | null
          source?: string | null
          svg_markup: string
          version: number
        }
        Update: {
          ai_model?: string | null
          created_at?: string
          created_by?: string | null
          icon_key?: string
          id?: string
          label?: string | null
          source?: string | null
          svg_markup?: string
          version?: number
        }
        Relationships: []
      }
      ticket_messages: {
        Row: {
          author_kind: string
          author_name: string
          body: string
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          internal: boolean
          ticket_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_kind?: string
          author_name?: string
          body: string
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          internal?: boolean
          ticket_id: string
          updated_at?: string
        }
        Update: {
          author_kind?: string
          author_name?: string
          body?: string
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          internal?: boolean
          ticket_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_messages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      time_entries: {
        Row: {
          billable: boolean
          business_id: string
          created_at: string
          created_by: string | null
          hours: number
          id: string
          invoice_id: string | null
          item_id: string | null
          note: string
          project_id: string
          staff_id: string | null
          updated_at: string
          work_date: string
        }
        ComputedFields: never
        Insert: {
          billable?: boolean
          business_id: string
          created_at?: string
          created_by?: string | null
          hours: number
          id?: string
          invoice_id?: string | null
          item_id?: string | null
          note?: string
          project_id: string
          staff_id?: string | null
          updated_at?: string
          work_date?: string
        }
        Update: {
          billable?: boolean
          business_id?: string
          created_at?: string
          created_by?: string | null
          hours?: number
          id?: string
          invoice_id?: string | null
          item_id?: string | null
          note?: string
          project_id?: string
          staff_id?: string | null
          updated_at?: string
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_entries_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "project_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
        ]
      }
      user_permission_overrides: {
        Row: {
          business_id: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          key: string
          mode: string
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          key: string
          mode?: string
          reason?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          key?: string
          mode?: string
          reason?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permission_overrides_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permission_overrides_key_fkey"
            columns: ["key"]
            isOneToOne: false
            referencedRelation: "access_permissions"
            referencedColumns: ["key"]
          },
        ]
      }
      user_preferences: {
        Row: {
          admin_layout: Json | null
          appearance: NonNullable<Json>
          live_writing: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_layout?: Json | null
          appearance?: NonNullable<Json>
          live_writing?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_layout?: Json | null
          appearance?: NonNullable<Json>
          live_writing?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      view_as_actions: {
        Row: {
          action: string
          admin_id: string
          after: NonNullable<Json>
          before: NonNullable<Json>
          business_id: string
          created_at: string
          id: number
          ip: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          business_id: string
          created_at?: string
          id?: never
          ip?: string
          session_id: string
        }
        Update: {
          action?: string
          admin_id?: string
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          business_id?: string
          created_at?: string
          id?: never
          ip?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "view_as_actions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "view_as_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      view_as_sessions: {
        Row: {
          admin_email: string
          admin_id: string
          admin_role: string
          allowed_actions: string[]
          business_id: string
          business_name: string
          end_reason: string
          ended_at: string | null
          ended_by: string | null
          expires_at: string
          id: string
          ip: string
          mode: string
          owner_email: string
          reason: string
          revoked: boolean
          started_at: string
          user_agent: string
        }
        ComputedFields: never
        Insert: {
          admin_email?: string
          admin_id: string
          admin_role?: string
          allowed_actions?: string[]
          business_id: string
          business_name?: string
          end_reason?: string
          ended_at?: string | null
          ended_by?: string | null
          expires_at: string
          id?: string
          ip?: string
          mode?: string
          owner_email?: string
          reason: string
          revoked?: boolean
          started_at?: string
          user_agent?: string
        }
        Update: {
          admin_email?: string
          admin_id?: string
          admin_role?: string
          allowed_actions?: string[]
          business_id?: string
          business_name?: string
          end_reason?: string
          ended_at?: string | null
          ended_by?: string | null
          expires_at?: string
          id?: string
          ip?: string
          mode?: string
          owner_email?: string
          reason?: string
          revoked?: boolean
          started_at?: string
          user_agent?: string
        }
        Relationships: []
      }
      visit_pack_wallet_passes: {
        Row: {
          created_at: string
          id: string
          last_synced_at: string | null
          object_id: string
          pack_id: string
          platform: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id: string
          pack_id: string
          platform?: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id?: string
          pack_id?: string
          platform?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "visit_pack_wallet_passes_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "loyalty_visit_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      visit_pack_wallet_queue: {
        Row: {
          attempts: number
          last_error: string | null
          next_attempt_at: string
          pack_id: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          pack_id: string
          queued_at?: string
        }
        Update: {
          attempts?: number
          last_error?: string | null
          next_attempt_at?: string
          pack_id?: string
          queued_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "visit_pack_wallet_queue_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: true
            referencedRelation: "loyalty_visit_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      voucher_redemptions: {
        Row: {
          amount_paise: number
          business_id: string | null
          created_at: string
          id: string
          redeemed_by: string | null
          reference: string
          voucher_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paise: number
          business_id?: string | null
          created_at?: string
          id?: string
          redeemed_by?: string | null
          reference?: string
          voucher_id: string
        }
        Update: {
          amount_paise?: number
          business_id?: string | null
          created_at?: string
          id?: string
          redeemed_by?: string | null
          reference?: string
          voucher_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "voucher_redemptions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "voucher_redemptions_voucher_id_fkey"
            columns: ["voucher_id"]
            isOneToOne: false
            referencedRelation: "vouchers"
            referencedColumns: ["id"]
          },
        ]
      }
      vouchers: {
        Row: {
          active: boolean
          business_id: string
          code: string
          created_at: string
          created_by: string | null
          description: string
          discount_type: string
          id: string
          max_uses: number | null
          min_order: number
          updated_at: string
          used_count: number
          valid_from: string | null
          valid_until: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          code: string
          created_at?: string
          created_by?: string | null
          description?: string
          discount_type?: string
          id?: string
          max_uses?: number | null
          min_order?: number
          updated_at?: string
          used_count?: number
          valid_from?: string | null
          valid_until?: string | null
          value: number
        }
        Update: {
          active?: boolean
          business_id?: string
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string
          discount_type?: string
          id?: string
          max_uses?: number | null
          min_order?: number
          updated_at?: string
          used_count?: number
          valid_from?: string | null
          valid_until?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "vouchers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_integration_log: {
        Row: {
          created_at: string
          id: number
          kind: string
          message: string
          ok: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          kind: string
          message?: string
          ok?: boolean
        }
        Update: {
          created_at?: string
          id?: never
          kind?: string
          message?: string
          ok?: boolean
        }
        Relationships: []
      }
      wallet_passes: {
        Row: {
          auth_token: string | null
          card_id: string
          created_at: string
          id: string
          last_synced_at: string | null
          object_id: string | null
          platform: string
          serial: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_token?: string | null
          card_id: string
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id?: string | null
          platform: string
          serial: string
          status?: string
          updated_at?: string
        }
        Update: {
          auth_token?: string | null
          card_id?: string
          created_at?: string
          id?: string
          last_synced_at?: string | null
          object_id?: string | null
          platform?: string
          serial?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_passes_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "loyalty_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_sync_queue: {
        Row: {
          attempts: number
          card_id: string
          last_error: string | null
          next_attempt_at: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          card_id: string
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
        }
        Update: {
          attempts?: number
          card_id?: string
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_sync_queue_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: true
            referencedRelation: "loyalty_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      warehouses: {
        Row: {
          active: boolean
          address: string
          branch_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string
          branch_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          branch_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "warehouses_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "warehouses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          business_id: string
          created_at: string
          endpoint_id: string | null
          event: string
          id: string
          ok: boolean
          response: string
          status_code: number | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          endpoint_id?: string | null
          event: string
          id?: string
          ok?: boolean
          response?: string
          status_code?: number | null
        }
        Update: {
          business_id?: string
          created_at?: string
          endpoint_id?: string | null
          event?: string
          id?: string
          ok?: boolean
          response?: string
          status_code?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_endpoints: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          created_by: string | null
          events: string[]
          id: string
          last_delivery_at: string | null
          last_status: number | null
          secret: string
          secret_ciphertext: string | null
          secret_iv: string | null
          secret_last4: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          created_by?: string | null
          events?: string[]
          id?: string
          last_delivery_at?: string | null
          last_status?: number | null
          secret?: string
          secret_ciphertext?: string | null
          secret_iv?: string | null
          secret_last4?: string
          updated_at?: string
          url: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          created_by?: string | null
          events?: string[]
          id?: string
          last_delivery_at?: string | null
          last_status?: number | null
          secret?: string
          secret_ciphertext?: string | null
          secret_iv?: string | null
          secret_last4?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_endpoints_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_items: {
        Row: {
          assignee_staff_id: string | null
          business_id: string
          created_at: string
          created_by: string | null
          details: string
          due_at: string | null
          history: NonNullable<Json>
          id: string
          stage_index: number
          status: string
          title: string
          updated_at: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          assignee_staff_id?: string | null
          business_id: string
          created_at?: string
          created_by?: string | null
          details?: string
          due_at?: string | null
          history?: NonNullable<Json>
          id?: string
          stage_index?: number
          status?: string
          title: string
          updated_at?: string
          workflow_id: string
        }
        Update: {
          assignee_staff_id?: string | null
          business_id?: string
          created_at?: string
          created_by?: string | null
          details?: string
          due_at?: string | null
          history?: NonNullable<Json>
          id?: string
          stage_index?: number
          status?: string
          title?: string
          updated_at?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_items_assignee_staff_id_fkey"
            columns: ["assignee_staff_id"]
            isOneToOne: false
            referencedRelation: "staff_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_items_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_items_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          created_by: string | null
          entity: string
          id: string
          industry: string
          name: string
          stages: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          created_by?: string | null
          entity?: string
          id?: string
          industry?: string
          name: string
          stages?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          created_by?: string | null
          entity?: string
          id?: string
          industry?: string
          name?: string
          stages?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflows_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      customer_points: {
        Row: {
          balance: number | null
          business_id: string | null
          customer_id: string | null
          lifetime: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "loyalty_ledger_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_ledger_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_levels: {
        Row: {
          business_id: string | null
          product_id: string | null
          qty: number | null
          warehouse_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "stock_movements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_org_invites: { Args: Record<PropertyKey, never>; Returns: number }
      accept_staff_invitation: { Args: { _token: string }; Returns: string }
      active_staff_for_me: {
        Args: { _staff_id: string }
        Returns: {
          access_expires_at: string | null
          appreciation_code: string
          appreciation_enabled: boolean
          archived_at: string | null
          branch_id: string | null
          business_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          deletion_reference_id: string | null
          department_id: string | null
          designation: string
          display_name: string
          email: string
          employee_code: string
          full_name: string
          id: string
          job_title: string
          joined_on: string | null
          login_created_here: boolean
          login_email: string
          login_mobile: string
          must_change_password: boolean
          phone: string
          photo_url: string
          recovery_until: string | null
          reports_to: string | null
          role_id: string | null
          setup_name_key: string | null
          shift_id: string | null
          show_photo: boolean
          status: string
          team_member_id: string | null
          team_name: string
          temp_password_expires_at: string | null
          updated_at: string
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "staff_members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_access_active: {
        Args: { _id: string; _type: string }
        Returns: boolean
      }
      admin_access_end: { Args: { _session_id?: string }; Returns: undefined }
      admin_access_start: {
        Args: {
          _admin: string
          _id: string
          _ip: string
          _minutes: number
          _reason: string
          _type: string
          _user_agent: string
        }
        Returns: string
      }
      admin_accounts: {
        Args: {
          _limit?: number
          _offset?: number
          _q?: string
          _status?: string
          _type?: string
        }
        Returns: {
          account_id: string
          account_type: string
          businesses: number
          email: string
          kind: string
          last_login: string
          name: string
          parent: string
          phone: string
          plan: string
          ref: string
          registered_at: string
          status: string
          total: number
        }[]
      }
      admin_add_affiliate: {
        Args: {
          _commission_type: string
          _commission_value: number
          _email: string
          _name: string
          _phone?: string
          _recurring: boolean
        }
        Returns: string
      }
      admin_approve_business: {
        Args: { _business_id: string }
        Returns: undefined
      }
      admin_assign_business: {
        Args: { _access?: string; _business_id: string; _group_id: string }
        Returns: undefined
      }
      admin_audit: {
        Args: {
          _action: string
          _actor: string
          _batch: string
          _business: string
          _campaign: string
          _details?: Json
          _label: string
          _module: string
          _new: string
          _perm: string
          _prev: string
          _reason: string
          _result: string
          _target_id: string
          _target_type: string
        }
        Returns: undefined
      }
      admin_backfill_user_ids: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      admin_bulk_access: {
        Args: {
          _business_id: string
          _expires?: string
          _keys: string[]
          _mode: string
          _reason: string
          _scope: string
          _scope_id: string
        }
        Returns: number
      }
      admin_close_out_business_loyalty: {
        Args: { _business_id: string; _reason: string; _typed_id: string }
        Returns: Json
      }
      admin_correct_referral: {
        Args: {
          _action: string
          _business_id: string
          _code: string
          _note?: string
          _reason: string
        }
        Returns: Json
      }
      admin_customer_delete_policy: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_delete_plan: {
        Args: { _confirm_name: string; _plan_id: string; _reason?: string }
        Returns: Json
      }
      admin_global_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_loyalty_limits: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_loyalty_overview: { Args: { _days?: number }; Returns: Json }
      admin_notification_unread: { Args: { _user: string }; Returns: number }
      admin_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_type: string
          businesses: number
          email: string
          last_login: string
          name: string
          parent: string
          phone: string
          registered_at: string
          status: string
          user_id: string
        }[]
      }
      admin_referral_analytics: { Args: { _days?: number }; Returns: Json }
      admin_reject_business: {
        Args: { _business_id: string; _reason?: string }
        Returns: undefined
      }
      admin_remove_loyalty_override: {
        Args: { _business_id: string; _reason: string }
        Returns: undefined
      }
      admin_save_customer_delete_policy: {
        Args: { _allowed: string[]; _default: string }
        Returns: undefined
      }
      admin_save_loyalty_override: {
        Args: {
          _business_id: string
          _expires_at?: string
          _o: Json
          _reason: string
        }
        Returns: undefined
      }
      admin_save_loyalty_settings: { Args: { _s: Json }; Returns: undefined }
      admin_set_background_job: {
        Args: { _enabled: boolean; _job: string }
        Returns: Json
      }
      admin_wallet_adjust: {
        Args: {
          _card_id: string
          _reason: string
          _request_id: string
          _rewards: number
          _stamps: number
        }
        Returns: Json
      }
      admin_wallet_card: { Args: { _card_id: string }; Returns: Json }
      admin_wallet_freeze: {
        Args: { _card_id: string; _freeze: boolean; _reason: string }
        Returns: Json
      }
      admin_wallet_pass_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_wallet_search: {
        Args: {
          _business?: string
          _limit?: number
          _offset?: number
          _q?: string
          _status?: string
        }
        Returns: Json
      }
      admin_wallet_unlink: {
        Args: { _card_id: string; _reason: string }
        Returns: Json
      }
      admin_whatsapp_review: {
        Args: Record<PropertyKey, never>
        Returns: {
          bid: string
          business_id: string
          name: string
          whatsapp: string
        }[]
      }
      advance_ai_request_history: {
        Args: {
          _duration_ms?: number
          _error_code?: string
          _error_summary?: string
          _http_status?: number
          _model?: string
          _provider?: string
          _provider_id?: string
          _provider_request_id?: string
          _request_id: string
          _response_metadata?: Json
          _status: string
        }
        Returns: boolean
      }
      advance_workflow_item: {
        Args: { _id: string; _note?: string; _to: number }
        Returns: undefined
      }
      affiliate_click_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          affiliate_id: string
          last30: number
          total: number
        }[]
      }
      affiliate_plan_rule_recurring: {
        Args: { _affiliate: string; _plan: string }
        Returns: boolean
      }
      affiliate_program_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      affiliate_rule_for: {
        Args: { _affiliate: string; _on: string; _plan: string }
        Returns: {
          active: boolean
          affiliate_id: string | null
          commission_type: string
          created_at: string
          created_by: string | null
          ends_on: string | null
          fixed_paise: number
          hold_days: number | null
          id: string
          min_payment_paise: number
          note: string
          percent: number
          plan_id: string | null
          recurring: boolean
          recurring_payments: number | null
          starts_on: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "affiliate_commission_rules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      affiliate_signup_dates: { Args: { _code: string }; Returns: string[] }
      ai_add_business_cost: {
        Args: { _business_id: string; _cost: number }
        Returns: boolean
      }
      ai_key_bump: { Args: { _key: string }; Returns: undefined }
      ai_key_reserve: { Args: { _key: string }; Returns: string }
      ai_logs_rollup_and_delete: { Args: { _ids: number[] }; Returns: number }
      ai_onboarding_state: { Args: { _business_id: string }; Returns: Json }
      ai_quota_ok: { Args: { _business_id: string }; Returns: boolean }
      ai_take_business_slot: { Args: { _business_id: string }; Returns: string }
      ai_usage_summary: {
        Args: {
          _business_id?: string
          _feature?: string
          _from_date: string
          _model?: string
          _ok?: boolean
          _provider?: string
          _to_date: string
        }
        Returns: Json
      }
      all_https_urls: { Args: { _urls: string[] }; Returns: boolean }
      allow_ai_request: {
        Args: { _business_id: string; _visitor_hash: string }
        Returns: boolean
      }
      allow_crm_ai: { Args: { _business_id: string }; Returns: boolean }
      allow_login_attempt: { Args: { _key_hash: string }; Returns: boolean }
      allow_studio_ai: { Args: { _business_id: string }; Returns: boolean }
      apply_affiliate: {
        Args: { _name: string; _payout_note?: string }
        Returns: string
      }
      apply_affiliate_details: {
        Args: {
          _channels: string
          _city: string
          _country: string
          _name: string
          _payout_note: string
          _phone: string
          _website: string
        }
        Returns: string
      }
      apply_affiliate_profile: {
        Args: {
          _accept_terms: boolean
          _channels: string
          _city: string
          _country: string
          _experience: string
          _name: string
          _organization: string
          _payout_note: string
          _phone: string
          _reason: string
          _state: string
          _website: string
          _whatsapp: string
        }
        Returns: string
      }
      apply_benefit_coupon: {
        Args: { _actor: string; _business_id: string; _coupon_id: string }
        Returns: Json
      }
      apply_subscription_payment: {
        Args: { _payment_id: string; _rzp_payment_id: string }
        Returns: boolean
      }
      apply_view_as_policies: {
        Args: { _readable?: boolean; _table: string }
        Returns: undefined
      }
      appreciation_page: { Args: { _code: string }; Returns: Json }
      approval_needed: {
        Args: { _amount: number; _business_id: string; _kind: string }
        Returns: boolean
      }
      approve_held_commissions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      assign_ai_model_test_run: {
        Args: {
          _actor: string
          _assignments: Json
          _run: string
          _working: number
        }
        Returns: undefined
      }
      assign_entity_id: {
        Args: {
          _business: string
          _group: string
          _key: string
          _type: string
          _user: string
        }
        Returns: string
      }
      attach_referral: {
        Args: { _business_id: string; _code: string }
        Returns: string
      }
      attendance_display: { Args: { _key: string }; Returns: Json }
      attendance_local_now: { Args: { _business_id: string }; Returns: string }
      attendance_new_secret: { Args: { _bytes: number }; Returns: string }
      attendance_qr_scan: {
        Args: {
          _accuracy?: number
          _action: string
          _lat?: number
          _lng?: number
          _staff_id: string
          _token: string
        }
        Returns: Json
      }
      attendance_terminal_action: {
        Args: { _action: string; _id: string }
        Returns: string
      }
      attendance_terminal_save: {
        Args: {
          _active: boolean
          _branch_id: string
          _business_id: string
          _id: string
          _name: string
        }
        Returns: string
      }
      attendance_token: {
        Args: { _secret: string; _slot: number; _terminal: string }
        Returns: string
      }
      automation_condition_ok: {
        Args: { _cond: Json; _payload: Json }
        Returns: boolean
      }
      automation_run_action: {
        Args: { _a: Json; _business_id: string; _payload: Json }
        Returns: string
      }
      automation_tick: { Args: Record<PropertyKey, never>; Returns: Json }
      book_appointment: {
        Args: {
          _business_id: string
          _email: string
          _guests?: number
          _name: string
          _notes: string
          _phone: string
          _resource: string
          _service: string
          _starts: string
        }
        Returns: Json
      }
      booking_busy: {
        Args: { _business_id: string; _from: string; _to: string }
        Returns: {
          ends_at: string
          resource_id: string
          starts_at: string
        }[]
      }
      booking_guest_load: {
        Args: { _business_id: string; _from: string; _to: string }
        Returns: {
          ends_at: string
          guests: number
          starts_at: string
        }[]
      }
      booking_lookup: { Args: { _token: string }; Returns: Json }
      booking_page: { Args: { _business_id: string }; Returns: Json }
      bulk_qr_activate: {
        Args: { _actor: string; _data: Json; _hash: string; _qr: string }
        Returns: Json
      }
      bulk_qr_activate_public: {
        Args: { _data: Json; _hash: string; _manage_hash: string; _qr: string }
        Returns: Json
      }
      bulk_qr_admin_manage_link: {
        Args: { _actor: string; _inventory: string; _new_hash: string }
        Returns: Json
      }
      bulk_qr_allow: {
        Args: {
          _action: string
          _limit: number
          _minutes: number
          _visitor: string
        }
        Returns: boolean
      }
      bulk_qr_append: { Args: { _batch: string; _rows: Json }; Returns: number }
      bulk_qr_assign_contacts: {
        Args: { _actor: string; _channel: string; _rows: Json }
        Returns: number
      }
      bulk_qr_brand: { Args: Record<PropertyKey, never>; Returns: Json }
      bulk_qr_capture_lead: {
        Args: { _data: Json; _hash: string; _kind: string; _qr: string }
        Returns: boolean
      }
      bulk_qr_dist_action: {
        Args: {
          _action: string
          _actor: string
          _ids: string[]
          _payload?: Json
        }
        Returns: Json
      }
      bulk_qr_group_action: {
        Args: {
          _action: string
          _actor: string
          _id: string
          _payload?: Json
          _target: string
        }
        Returns: Json
      }
      bulk_qr_lead_rank: { Args: { _s: string }; Returns: number }
      bulk_qr_lead_update: {
        Args: {
          _actor: string
          _lead: string
          _note?: string
          _note_kind?: string
          _patch: Json
        }
        Returns: Json
      }
      bulk_qr_manage_get: { Args: { _hash: string }; Returns: Json }
      bulk_qr_manage_revoke: { Args: { _hash: string }; Returns: boolean }
      bulk_qr_manage_rotate: {
        Args: { _hash: string; _new_hash: string }
        Returns: Json
      }
      bulk_qr_manage_save: {
        Args: { _data: Json; _hash: string }
        Returns: boolean
      }
      bulk_qr_notify: {
        Args: {
          _batch?: string
          _body?: string
          _business?: string
          _campaign?: string
          _category: string
          _inventory?: string
          _key: string
          _lead?: string
          _status?: string
          _title: string
        }
        Returns: string
      }
      bulk_qr_page: { Args: { _hash: string; _qr: string }; Returns: Json }
      bulk_qr_profile: { Args: { _qr: string }; Returns: Json }
      bulk_qr_restore_revoked: {
        Args: {
          _actor: string
          _cipher: string
          _hash: string
          _id: string
          _iv: string
        }
        Returns: Json
      }
      bulk_qr_retire_for_business: {
        Args: { _business_id: string; _reason: string }
        Returns: number
      }
      bulk_qr_review_brand: { Args: { _business: string }; Returns: Json }
      bulk_qr_save_draft: {
        Args: { _actor: string; _draft: Json; _hash: string; _qr: string }
        Returns: Json
      }
      bulk_qr_started: {
        Args: { _hash: string; _product: string; _qr: string; _visitor: string }
        Returns: boolean
      }
      bulk_qr_upsert_lead: {
        Args: {
          _business?: string
          _data: Json
          _inventory: string
          _source: string
          _stage: string
        }
        Returns: string
      }
      bulk_qr_visit: {
        Args: { _hash: string; _qr: string; _visitor: string }
        Returns: boolean
      }
      business_ai_hub_allowed: {
        Args: { _business_id: string; _permission: string }
        Returns: boolean
      }
      business_ai_task_enabled: {
        Args: { _business_id: string; _feature: string }
        Returns: boolean
      }
      business_bulk_qr_links: {
        Args: { _business_id: string }
        Returns: {
          activated_at: string
          destination: string
          google_url: string
          qr_id: string
        }[]
      }
      business_dependency_report: {
        Args: { _business_id: string }
        Returns: Json
      }
      business_entitlements: { Args: { _business_id: string }; Returns: Json }
      business_growth_summary: { Args: { _business_id: string }; Returns: Json }
      business_limit: {
        Args: { _business_id: string; _key: string }
        Returns: number
      }
      business_loyalty_holdings: {
        Args: { _business_id: string }
        Returns: Json
      }
      business_module_access: { Args: { _business_id: string }; Returns: Json }
      business_open_for_public: {
        Args: { _business_id: string }
        Returns: boolean
      }
      business_org_links: {
        Args: { _business_id: string }
        Returns: {
          access_level: string
          created_at: string
          group_id: string
          kind: string
          name: string
          public_id: string
          status: string
        }[]
      }
      business_permissions: { Args: { _business_id: string }; Returns: Json }
      business_plan_id: { Args: { _business_id: string }; Returns: string }
      business_publicly_listed: {
        Args: { _business_id: string }
        Returns: boolean
      }
      business_service_open: {
        Args: { _business_id: string }
        Returns: boolean
      }
      business_usage: {
        Args: { _business_id: string }
        Returns: {
          ai_drafts_month: number
          branches: number
          departments: number
          max_ai_drafts_month: number
          max_branches: number
          max_departments: number
          max_staff: number
          plan_id: string
          plan_name: string
        }[]
      }
      business_user_ids: {
        Args: { _business_id: string; _perms?: string[] }
        Returns: {
          user_id: string
        }[]
      }
      calc_line_items: {
        Args: { _items: Json }
        Returns: Record<string, unknown>
      }
      call_next_token: { Args: { _counter: string }; Returns: string }
      caller_belongs_to_business: {
        Args: { _business_id: string }
        Returns: boolean
      }
      can_manage_business: { Args: { _business_id: string }; Returns: boolean }
      can_manage_credential_scope: {
        Args: { _business: string; _group: string; _scope: string }
        Returns: boolean
      }
      can_manage_payroll: { Args: { _business_id: string }; Returns: boolean }
      can_manage_staff_documents: {
        Args: { _staff_id: string }
        Returns: boolean
      }
      can_manage_tasks: { Args: { _business_id: string }; Returns: boolean }
      can_post_announcements: {
        Args: { _business_id: string }
        Returns: boolean
      }
      can_read_design_asset: { Args: { _name: string }; Returns: boolean }
      can_read_hr_file: { Args: { _path: string }; Returns: boolean }
      can_reveal_credential_scope: {
        Args: { _business: string; _group: string; _scope: string }
        Returns: boolean
      }
      can_see_entity: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["entity_ids"]["Row"],
            Database["public"]["Tables"]["entity_ids"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      cancel_ai_key_batch: { Args: { _job: string }; Returns: undefined }
      cancel_booking: { Args: { _token: string }; Returns: Json }
      cancel_leave: { Args: { _id: string }; Returns: undefined }
      check_location_ok: {
        Args: { _lat: number; _lng: number }
        Returns: undefined
      }
      claim_ai_idempotency: {
        Args: { _business_id: string; _feature: string; _request_key: string }
        Returns: Json
      }
      claim_ai_model_test: {
        Args: { _actor: string; _lease: string; _run: string }
        Returns: Json
      }
      claim_promotion_offer: {
        Args: {
          _claimant_contact?: string
          _claimant_key: string
          _claimant_name?: string
          _code: string
        }
        Returns: Json
      }
      claim_review_generation: {
        Args: {
          _business_id: string
          _input_hash: string
          _request_id: string
          _visitor_hash: string
        }
        Returns: boolean
      }
      clear_ai_logs: {
        Args: {
          _business_id?: string
          _from?: string
          _ids?: number[]
          _mode: string
          _provider?: string
          _reason?: string
          _to?: string
        }
        Returns: Json
      }
      client_approval: { Args: { _token: string }; Returns: Json }
      confirm_ai_key_batch: { Args: { _job: string }; Returns: undefined }
      convert_lead_to_customer: { Args: { _lead_id: string }; Returns: string }
      convert_quote_to_invoice: { Args: { _quote: string }; Returns: string }
      coupon_expiry_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      create_nfc_chip: {
        Args: {
          _branch_id?: string
          _business_id?: string
          _fixed_url?: string
          _label: string
          _product_id: string
          _staff_id?: string
          _url_mode: string
        }
        Returns: string
      }
      create_organization: {
        Args: {
          _contact_email?: string
          _kind: string
          _name: string
          _phone?: string
        }
        Returns: Json
      }
      create_support_ticket: {
        Args: {
          _business_id: string
          _description: string
          _email: string
          _name: string
          _phone: string
          _subject: string
        }
        Returns: string
      }
      crm_can_edit: {
        Args: { _assigned: string; _branch_id: string; _business_id: string }
        Returns: boolean
      }
      crm_can_report: { Args: { _business_id: string }; Returns: boolean }
      crm_can_see: {
        Args: { _assigned: string; _branch_id: string; _business_id: string }
        Returns: boolean
      }
      crm_customer_delete_preview: {
        Args: { _customer_id: string }
        Returns: Json
      }
      crm_parent_access: {
        Args: { _customer: string; _edit: boolean; _lead: string }
        Returns: boolean
      }
      crm_team: {
        Args: { _business_id: string }
        Returns: {
          branch_id: string
          can_own: boolean
          full_name: string
          id: string
        }[]
      }
      customer_active_loyalty: { Args: { _customer_id: string }; Returns: Json }
      customer_delete_options: { Args: { _business_id: string }; Returns: Json }
      customer_delete_policy_for: {
        Args: { _business_id: string }
        Returns: string
      }
      customer_order_status: {
        Args: { _order_id: string }
        Returns: {
          created_at: string
          items: Json
          order_no: number
          status: string
          subtotal: number
          table_label: string
        }[]
      }
      customer_voucher_issue: {
        Args: {
          _business_id: string
          _discount_type: string
          _expires_at: string
          _kind: string
          _max_uses: number
          _min_order: number
          _name: string
          _phone: string
          _reward: string
          _template_id: string
          _terms: string
          _title: string
          _value: number
        }
        Returns: Json
      }
      customer_voucher_public: { Args: { _code: string }; Returns: Json }
      customer_voucher_redeem: {
        Args: {
          _amount?: number
          _code: string
          _note?: string
          _request_id: string
        }
        Returns: Json
      }
      customer_voucher_reverse: {
        Args: { _event_id: string; _reason: string }
        Returns: Json
      }
      customer_voucher_revoke: {
        Args: { _code: string; _reason: string }
        Returns: Json
      }
      decide_affiliate_payout_request: {
        Args: {
          _approve: boolean
          _id: string
          _note: string
          _reference?: string
        }
        Returns: string
      }
      decide_approval: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: string
      }
      decide_attendance_correction: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: undefined
      }
      decide_client_approval: {
        Args: {
          _approve: boolean
          _comment: string
          _name: string
          _token: string
        }
        Returns: undefined
      }
      decide_leave: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: undefined
      }
      decide_permission_request: {
        Args: { _approve: boolean; _days: number; _id: string; _note: string }
        Returns: undefined
      }
      decide_permission_request_input: {
        Args: { _approve: boolean; _days?: number; _id: string; _note?: string }
        Returns: undefined
      }
      decide_quote: {
        Args: {
          _accept: boolean
          _comment: string
          _name: string
          _token: string
        }
        Returns: string
      }
      decide_referral: {
        Args: { _approve: boolean; _reason?: string; _referral_id: string }
        Returns: undefined
      }
      deletion_request_cancel: {
        Args: { _id: string; _note: string }
        Returns: Json
      }
      deletion_request_create: {
        Args: {
          _business_id: string
          _confirm: string
          _reason: string
          _subject_id: string
          _subject_type: string
        }
        Returns: Json
      }
      deletion_request_decide: {
        Args: { _decision: string; _id: string; _note: string }
        Returns: Json
      }
      deletion_request_is_main_owner: {
        Args: { _business_id: string; _user_id: string }
        Returns: boolean
      }
      deletion_request_owner_count: {
        Args: { _business_id: string }
        Returns: number
      }
      deletion_request_owner_options: {
        Args: { _business_id: string }
        Returns: {
          email: string
          id: string
        }[]
      }
      deletion_request_verify: { Args: { _id: string }; Returns: Json }
      distance_m: {
        Args: { lat1: number; lat2: number; lng1: number; lng2: number }
        Returns: number
      }
      draft_similarity: {
        Args: { _business_id: string; _text: string }
        Returns: {
          opening_sim: number
          text_sim: number
        }[]
      }
      ensure_review_qr_codes: { Args: { _business_id: string }; Returns: Json }
      ensure_review_qr_codes_internal: {
        Args: { _business_id: string }
        Returns: Json
      }
      entity_label: { Args: { _key: string; _type: string }; Returns: string }
      entity_prefix: { Args: { _type: string }; Returns: string }
      expire_quotations: { Args: { _business_id: string }; Returns: number }
      feedback_summary: { Args: { _business_id: string }; Returns: Json }
      finance_dashboard_summary: {
        Args: { _business_id: string; _from: string; _to: string }
        Returns: Json
      }
      finish_ai_model_test: {
        Args: {
          _actor: string
          _lease: string
          _ok: boolean
          _run: string
          _skip: boolean
          _stop?: string
        }
        Returns: undefined
      }
      finish_review_generation: { Args: { _request_id: string }; Returns: Json }
      fire_automation_event: {
        Args: {
          _business_id: string
          _event: string
          _payload: Json
          _ref: string
        }
        Returns: undefined
      }
      force_purge_business: {
        Args: { _business_id: string; _reason: string; _typed_id: string }
        Returns: Json
      }
      force_purge_organization: {
        Args: { _group_id: string; _reason: string; _typed_confirm: string }
        Returns: Json
      }
      generate_business_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_coupon_batch: {
        Args: { _count: number; _prefix?: string; _template_id: string }
        Returns: string
      }
      generate_smart_batch: {
        Args: {
          _name: string
          _notes?: string
          _product_type: string
          _quantity: number
        }
        Returns: string
      }
      growth_overview: { Args: { _from?: string; _to?: string }; Returns: Json }
      has_any_business_permission: {
        Args: {
          _branch_id?: string
          _business_id: string
          _permissions: string[]
        }
        Returns: boolean
      }
      has_business_permission: {
        Args: { _branch_id?: string; _business_id: string; _permission: string }
        Returns: boolean
      }
      has_crm_own: { Args: { _business_id: string }; Returns: boolean }
      has_feature: {
        Args: { _business_id: string; _key: string }
        Returns: boolean
      }
      has_feature_for: {
        Args: { _business_id: string; _key: string; _user: string }
        Returns: boolean
      }
      has_legal_hold: {
        Args: { _entity_id: string; _entity_type: string }
        Returns: boolean
      }
      has_platform_permission: { Args: { _perm: string }; Returns: boolean }
      has_platform_permission_for: {
        Args: { _perm: string; _uid: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hex_luminance: { Args: { _hex: string }; Returns: number }
      hr_file_staff_id: { Args: { _path: string }; Returns: string }
      in_business: { Args: { _business_id: string }; Returns: boolean }
      india_place_paths: {
        Args: { p_limit: number; p_offset: number; p_state: string }
        Returns: string
      }
      industry_category_settings_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          category_id: string
          enabled: boolean
          label: string
          position: number
        }[]
      }
      invitation_info: {
        Args: { _token: string }
        Returns: {
          business_name: string
          email: string
          expired: boolean
          full_name: string
          role_name: string
          status: string
        }[]
      }
      invoice_project_time: { Args: { _project: string }; Returns: string }
      is_announcement_for_me: { Args: { _id: string }; Returns: boolean }
      is_business_staff: { Args: { _business_id: string }; Returns: boolean }
      is_my_staff: { Args: { _staff_id: string }; Returns: boolean }
      is_super_admin_role: { Args: { _role_id: string }; Returns: boolean }
      is_task_for_me: { Args: { _task_id: string }; Returns: boolean }
      landing_business_open: {
        Args: { _business_id: string }
        Returns: boolean
      }
      landing_page_business: {
        Args: { _business_id: string; _slug: string }
        Returns: {
          account_status: string
          address: string
          business_email: string
          business_type: string
          city: string
          custom_business_type_name: string
          description: string
          facebook: string
          id: string
          instagram: string
          linkedin: string
          location: string
          logo_url: string
          maps_direction_link: string
          name: string
          phone: string
          postal_code: string
          state: string
          twitter: string
          website: string
          whatsapp: string
          youtube: string
        }[]
      }
      location_customer_visible: { Args: { _id: string }; Returns: boolean }
      loyalty_account_action: {
        Args: {
          _amount: number
          _code: string
          _customer_id: string
          _event_id?: string
          _expires_at: string
          _kind: string
          _reason: string
          _request_id: string
          _tier: string
        }
        Returns: Json
      }
      loyalty_account_balance: {
        Args: {
          _a: Omit<
            Database["public"]["Tables"]["loyalty_accounts"]["Row"],
            Database["public"]["Tables"]["loyalty_accounts"]["ComputedFields"]
          >
        }
        Returns: number
      }
      loyalty_account_issue: {
        Args: {
          _customer_id: string
          _expires_at: string
          _initial: number
          _program_id: string
          _reason: string
          _request_id: string
          _tier: string
        }
        Returns: Json
      }
      loyalty_account_public: { Args: { _code: string }; Returns: Json }
      loyalty_bonus_stamps: {
        Args: { _card_id: string; _n: number; _note: string }
        Returns: number
      }
      loyalty_can: {
        Args: { _action: string; _business_id: string }
        Returns: boolean
      }
      loyalty_card_public: { Args: { _code: string }; Returns: Json }
      loyalty_enroll: {
        Args: { _name: string; _phone: string; _program_id: string }
        Returns: string
      }
      loyalty_enroll_ref: {
        Args: {
          _name: string
          _phone: string
          _program_id: string
          _ref: string
        }
        Returns: string
      }
      loyalty_limits_for: { Args: { _business_id: string }; Returns: Json }
      loyalty_new_ref_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      loyalty_program_delete: { Args: { _id: string }; Returns: string }
      loyalty_program_dependencies: { Args: { _id: string }; Returns: Json }
      loyalty_program_public: { Args: { _program_id: string }; Returns: Json }
      loyalty_program_set_status: {
        Args: { _id: string; _status: string }
        Returns: string
      }
      loyalty_redeem: { Args: { _code: string; _note?: string }; Returns: Json }
      loyalty_source_action:
        | {
            Args: {
              _action: string
              _code: string
              _minor: number
              _reason: string
              _request_id: string
              _reward_index: number
            }
            Returns: Json
          }
        | {
            Args: {
              _action: string
              _code: string
              _expected_rules: Json
              _minor: number
              _reason: string
              _request_id: string
              _reward_index: number
            }
            Returns: Json
          }
      loyalty_source_credit: {
        Args: { _currency: string; _minor: number; _rules: Json; _type: string }
        Returns: number
      }
      loyalty_stamp: {
        Args: { _code: string; _count: number; _note?: string }
        Returns: Json
      }
      loyalty_take_back_stamps: {
        Args: { _card_id: string; _n: number; _note: string }
        Returns: number
      }
      manages_any_business: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      manages_group_member: { Args: { _group_id: string }; Returns: boolean }
      mark_announcement: {
        Args: { _ack: boolean; _id: string }
        Returns: undefined
      }
      mark_appreciation: {
        Args: { _id: string; _note: string; _status: string }
        Returns: undefined
      }
      mark_review_draft: {
        Args: {
          _final_text: string
          _google_opened: boolean
          _id: string
          _token: string
        }
        Returns: boolean
      }
      master_override_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      master_qr_action: {
        Args: {
          _action: string
          _business_id?: string
          _ids: string[]
          _reason?: string
          _source: string
        }
        Returns: Json
      }
      master_qr_one: {
        Args: {
          _action: string
          _business_id: string
          _id: string
          _reason: string
          _source: string
        }
        Returns: Json
      }
      moderate_appreciation: {
        Args: { _id: string; _note: string; _reason: string; _status: string }
        Returns: undefined
      }
      my_admin_access: { Args: Record<PropertyKey, never>; Returns: Json }
      my_affiliate_lead_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          affiliate_note: string
          created_at: string
          lead_id: string
          new_status: string
          old_status: string
        }[]
      }
      my_appreciations: { Args: { _staff_id: string }; Returns: Json }
      my_loyalty_limits: { Args: { _business_id: string }; Returns: Json }
      my_org_referral_code: { Args: { _group_id: string }; Returns: string }
      my_organizations: {
        Args: Record<PropertyKey, never>
        Returns: {
          clients: number
          id: string
          kind: string
          members: number
          name: string
          public_id: string
          role: string
          status: string
        }[]
      }
      my_platform_access: { Args: Record<PropertyKey, never>; Returns: Json }
      my_referral_code: { Args: { _business_id: string }; Returns: string }
      my_staff_id: { Args: { _business_id: string }; Returns: string }
      my_view_as: { Args: Record<PropertyKey, never>; Returns: Json }
      my_workplaces: {
        Args: Record<PropertyKey, never>
        Returns: {
          bid: string
          branch_id: string
          branch_name: string
          business_id: string
          business_name: string
          full_name: string
          job_title: string
          must_change_password: boolean
          permissions: string[]
          role_name: string
          role_scope: string
          shift_end: string
          shift_name: string
          shift_start: string
          staff_id: string
          timezone: string
        }[]
      }
      new_appreciation_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      new_public_id: {
        Args: { _len?: number; _prefix: string }
        Returns: string
      }
      new_qr_public_id: { Args: Record<PropertyKey, never>; Returns: string }
      new_smart_code: { Args: Record<PropertyKey, never>; Returns: string }
      new_summary: { Args: { _p: Json; _t: string }; Returns: string }
      next_crm_number: {
        Args: { _business_id: string; _kind: string; _year: number }
        Returns: number
      }
      normalise_public_id: { Args: { _q: string }; Returns: string }
      normalize_whatsapp_number: { Args: { _v: string }; Returns: string }
      notify_users: {
        Args: {
          _body: string
          _business_id: string
          _kind: string
          _link: string
          _only?: string
          _perms: string[]
          _title: string
        }
        Returns: undefined
      }
      org_can_manage_business: {
        Args: { _business_id: string }
        Returns: boolean
      }
      org_decide_client: {
        Args: { _approve: boolean; _business_id: string; _group_id: string }
        Returns: undefined
      }
      org_invite_member: {
        Args: {
          _business_ids?: string[]
          _department_id?: string
          _email: string
          _group_id: string
          _role: string
        }
        Returns: string
      }
      org_portfolio: {
        Args: { _group_id: string }
        Returns: {
          access_level: string
          account_status: string
          avg_rating: number
          bid: string
          business_id: string
          department_id: string
          drafts_30d: number
          feedback_30d: number
          link_status: string
          name: string
          plan_id: string
        }[]
      }
      org_prefix: { Args: { _kind: string }; Returns: string }
      org_remove_member: { Args: { _member_id: string }; Returns: undefined }
      org_request_client: {
        Args: {
          _access?: string
          _bid: string
          _department_id?: string
          _group_id: string
        }
        Returns: string
      }
      org_revoke_client: {
        Args: { _business_id: string; _group_id: string }
        Returns: undefined
      }
      org_role: { Args: { _group_id: string }; Returns: string }
      owner_card_add: {
        Args: { _name: string; _phone: string; _program_id: string }
        Returns: string
      }
      owner_card_freeze: {
        Args: { _card_id: string; _freeze: boolean; _reason: string }
        Returns: Json
      }
      owner_card_unlink: {
        Args: { _card_id: string; _reason: string }
        Returns: Json
      }
      owner_card_update: {
        Args: {
          _card_id: string
          _name: string
          _phone: string
          _reason: string
        }
        Returns: Json
      }
      owner_correct_points: {
        Args: {
          _business_id: string
          _customer_id: string
          _points: number
          _reason: string
          _request_id: string
        }
        Returns: Json
      }
      owner_correct_stamp: {
        Args: {
          _code: string
          _reason: string
          _request_id: string
          _rewards: number
          _stamps: number
        }
        Returns: Json
      }
      owner_referral_decide: {
        Args: { _action: string; _reason: string; _referral_id: string }
        Returns: Json
      }
      owner_smart_qr_lifecycle: {
        Args: { _action: string; _ids: string[]; _reason?: string }
        Returns: Json
      }
      owns_business_directly: {
        Args: { _business_id: string }
        Returns: boolean
      }
      owns_business_group: { Args: { _group_id: string }; Returns: boolean }
      password_change_pending: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pay_lines_ok: { Args: { _lines: Json }; Returns: boolean }
      pay_lines_sum: { Args: { _lines: Json }; Returns: number }
      place_customer_order: {
        Args: {
          _address?: string
          _business_id: string
          _items: Json
          _mode: string
          _name: string
          _note?: string
          _phone: string
          _table_token: string
        }
        Returns: {
          order_id: string
          order_no: number
          subtotal: number
        }[]
      }
      place_id_usage: {
        Args: { _business_id: string; _place_id: string }
        Returns: Json
      }
      place_shop_order: {
        Args: {
          _address: string
          _business_id: string
          _email: string
          _fulfilment: string
          _items: Json
          _name: string
          _notes: string
          _phone: string
        }
        Returns: string
      }
      plan_usage: {
        Args: { _plan_ids: string[] }
        Returns: {
          plan_id: string
          usage: Json
        }[]
      }
      plan_usage_counts: { Args: { _plan_id: string }; Returns: Json }
      platform_admin_add: {
        Args: { _email: string; _note?: string; _role_id: string }
        Returns: string
      }
      platform_admin_update: {
        Args: {
          _active: boolean
          _id: string
          _remove?: boolean
          _role_id: string
        }
        Returns: undefined
      }
      platform_business_directory: {
        Args: {
          _limit?: number
          _offset?: number
          _search?: string
          _status?: string
        }
        Returns: {
          account_status: string
          bid: string
          branches: number
          business_type: string
          city: string
          created_at: string
          demo_end_date: string
          feedback_count: number
          id: string
          last_activity: string
          name: string
          owner_email: string
          owner_mobile: string
          owner_name: string
          paid_until: string
          plan_id: string
          setup_completed: boolean
          staff: number
          subscription_status: string
          total_count: number
        }[]
      }
      platform_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      platform_permission_catalog: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      platform_permission_is_read: { Args: { _perm: string }; Returns: boolean }
      platform_permission_ok: { Args: { _perm: string }; Returns: boolean }
      platform_role_delete: { Args: { _id: string }; Returns: undefined }
      platform_role_label: { Args: { _uid: string }; Returns: string }
      platform_role_save: {
        Args: {
          _active: boolean
          _description: string
          _id: string
          _name: string
          _permissions: string[]
        }
        Returns: string
      }
      portfolio_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_status: string
          avg_rating: number
          bid: string
          branches: number
          business_type: string
          drafts_total: number
          feedback_new: number
          feedback_total: number
          id: string
          leads_open: number
          location: string
          my_role: string
          name: string
          plan_name: string
          setup_completed: boolean
          subscription_status: string
        }[]
      }
      prepare_payroll_run: {
        Args: { _business_id: string; _period: string }
        Returns: string
      }
      process_ai_key_batch: { Args: { _job: string }; Returns: number }
      promo_wallet_balance: { Args: { _business_id: string }; Returns: number }
      promotion_business_available: {
        Args: { _business_id: string }
        Returns: boolean
      }
      public_business_theme: { Args: { _key: string }; Returns: Json }
      public_catalog: {
        Args: { _business_id: string }
        Returns: {
          category: string
          description: string
          diet: string
          id: string
          is_available: boolean
          name: string
          price: number
        }[]
      }
      public_default_review_platform: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          enabled: boolean
          note: string
        }[]
      }
      public_flood_ok: {
        Args: {
          _business_id: string
          _key: string
          _kind: string
          _max: number
          _window: string
        }
        Returns: boolean
      }
      public_gallery: {
        Args: { _token: string }
        Returns: {
          business_name: string
          gallery_url: string
          shoot_date: string
          status: string
          title: string
        }[]
      }
      public_kb: { Args: { _business_id: string }; Returns: Json }
      public_promotion_business_name: {
        Args: { _business_id: string }
        Returns: string
      }
      public_review_destinations: {
        Args: { _business_id: string; _destination_id?: string }
        Returns: {
          branch_name: string
          destination_id: string
          destination_url: string
          display_name: string
          is_default: boolean
          location_id: string
          platform_key: string
          sort_order: number
        }[]
      }
      public_review_locations: { Args: { _business_id: string }; Returns: Json }
      public_review_qr_available: {
        Args: { _business_id: string; _source: string }
        Returns: boolean
      }
      public_review_qr_destination: {
        Args: { _business_id: string; _code: string }
        Returns: {
          destination_id: string
        }[]
      }
      public_review_staff: {
        Args: { _business_id: string }
        Returns: {
          gender: string
          name: string
          role: string
        }[]
      }
      public_room_availability: {
        Args: { _business_id: string; _from: string; _to: string }
        Returns: {
          base_rate: number
          capacity: number
          description: string
          free: number
          name: string
          room_type_id: string
        }[]
      }
      public_table: {
        Args: { _business_id: string; _token: string }
        Returns: {
          id: string
          label: string
        }[]
      }
      publish_loyalty_draft: { Args: { _draft_id: string }; Returns: string }
      publish_qr_template: { Args: { _id: string }; Returns: number }
      purge_business: {
        Args: { _business_id: string; _typed_id: string }
        Returns: undefined
      }
      purge_expired_ai_logs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      qr_template_problems: {
        Args: { _design: Json; _double_sided: boolean }
        Returns: string[]
      }
      qr_templates_for_business: {
        Args: { _business_id: string }
        Returns: {
          category: string
          collection: string
          description: string
          design: Json
          design_category: string
          double_sided: boolean
          dpi: number
          featured: boolean
          height_mm: number
          height_value: number
          id: string
          is_default: boolean
          name: string
          orientation: string
          published_at: string
          size_preset: string
          unit: string
          version: number
          width_mm: number
          width_value: number
        }[]
      }
      queue_board: { Args: { _business_id: string }; Returns: Json }
      quote_public: { Args: { _token: string }; Returns: Json }
      random_bid: { Args: Record<PropertyKey, never>; Returns: string }
      random_public_id: { Args: { _prefix: string }; Returns: string }
      record_affiliate_payout: {
        Args: {
          _affiliate_id: string
          _commission_ids: string[]
          _method: string
          _reference: string
        }
        Returns: string
      }
      record_ai_model_outcome: {
        Args: {
          _key: string
          _kind: string
          _model: string
          _ms: number
          _ok: boolean
          _ttft: number
        }
        Returns: undefined
      }
      record_appreciation_scan: { Args: { _code: string }; Returns: undefined }
      record_nfc_encoding: {
        Args: {
          _action: string
          _chip_id: string
          _chip_uid: string
          _detail?: string
          _method: string
          _success: boolean
          _url: string
        }
        Returns: string
      }
      record_review_event: {
        Args: {
          _business_id: string
          _destination: string
          _event: string
          _final_text?: string
          _id: string
          _token: string
        }
        Returns: boolean
      }
      record_review_link_open: {
        Args: {
          _business_id: string
          _destination: string
          _location?: string
          _session: string
        }
        Returns: boolean
      }
      record_review_link_return: {
        Args: { _business_id: string; _destination: string; _session: string }
        Returns: boolean
      }
      redeem_promotion_code: {
        Args: {
          _business_id?: string
          _code: string
          _customer_key?: string
          _idempotency_key?: string
          _module_key: string
          _order_amount_paise: number
          _reference?: string
        }
        Returns: Json
      }
      register_business: {
        Args: {
          _business_type: string
          _city: string
          _name: string
          _phone: string
        }
        Returns: string
      }
      replace_review_qr: {
        Args: { _id: string; _reason: string }
        Returns: Json
      }
      request_affiliate_payout: {
        Args: { _details: string; _method: string }
        Returns: string
      }
      request_attendance_correction: {
        Args: {
          _check_in: string
          _check_out: string
          _reason: string
          _staff_id: string
          _work_date: string
        }
        Returns: string
      }
      request_leave: {
        Args: {
          _end: string
          _half_day: boolean
          _reason: string
          _staff_id: string
          _start: string
          _type: string
        }
        Returns: string
      }
      request_po_approval: { Args: { _id: string }; Returns: undefined }
      request_stay: {
        Args: {
          _business_id: string
          _check_in: string
          _check_out: string
          _email?: string
          _guests: number
          _name: string
          _note?: string
          _phone: string
          _room_type_id: string
          _rooms: number
        }
        Returns: string
      }
      resolve_entity_id: { Args: { _q: string }; Returns: Json }
      resolve_review_qr: { Args: { _public_id: string }; Returns: Json }
      resolve_smart_code: {
        Args: { _code: string; _via?: string }
        Returns: {
          business_id: string
          custom_url: string
          destination_kind: string
          landing_slug: string
          staff_code: string
          state: string
        }[]
      }
      respond_service_order: {
        Args: { _action: string; _id: string; _note?: string; _rating?: number }
        Returns: undefined
      }
      restore_business: { Args: { _business_id: string }; Returns: undefined }
      reverse_promotion_redemption: {
        Args: { _reason?: string; _redemption_id: string }
        Returns: Json
      }
      review_attendance: {
        Args: { _approve: boolean; _id: string; _note?: string }
        Returns: undefined
      }
      review_invitation_crm_consent: {
        Args: { _business_id: string; _channel: string; _recipient: string }
        Returns: {
          consented: boolean
          matched: boolean
        }[]
      }
      review_location_report: {
        Args: {
          _business_id?: string
          _platform?: string
          _since?: string
          _until?: string
        }
        Returns: Json
      }
      review_qr_context: {
        Args: { _business_id: string; _src: string }
        Returns: Json
      }
      review_qr_history: { Args: { _id: string }; Returns: Json }
      review_qr_lifecycle: {
        Args: { _action: string; _ids: string[]; _reason?: string }
        Returns: Json
      }
      review_qr_purge: {
        Args: { _ids: string[]; _override?: boolean; _reason?: string }
        Returns: Json
      }
      review_qr_purge_expired: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      review_qr_purge_row: {
        Args: { _actor: string; _id: string; _mode: string; _reason: string }
        Returns: boolean
      }
      review_qr_report: {
        Args: { _business_id?: string; _since?: string; _until?: string }
        Returns: Json
      }
      review_qr_retention_days: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      review_qr_retire_for_business: {
        Args: { _business_id: string; _reason: string }
        Returns: number
      }
      review_qr_team_staff: {
        Args: { _business_id: string; _src: string }
        Returns: Json
      }
      review_tracking_report: {
        Args: {
          _business_id?: string
          _page?: number
          _since?: string
          _until?: string
        }
        Returns: Json
      }
      rooms_free: {
        Args: {
          _from: string
          _ignore?: string
          _room_type_id: string
          _to: string
        }
        Returns: number
      }
      save_ai_feature_route: {
        Args: {
          _backup: string
          _backup_model: string
          _business: string
          _feature: string
          _model: string
          _provider: string
        }
        Returns: undefined
      }
      save_ai_platform_feature_route: {
        Args: {
          _backup: string
          _backup_model: string
          _byok: string
          _fallback: boolean
          _feature: string
          _model: string
          _provider: string
        }
        Returns: undefined
      }
      save_business_setup: {
        Args: {
          _business: Json
          _business_id: string
          _services: Json
          _team: Json
        }
        Returns: undefined
      }
      search_records: {
        Args: { _limit?: number; _q: string }
        Returns: {
          business_id: string
          entity_type: string
          label: string
          public_id: string
          sublabel: string
        }[]
      }
      seed_preset_roles: { Args: { _business_id: string }; Returns: undefined }
      set_ai_onboarding: {
        Args: { _business_id: string; _status: string }
        Returns: string
      }
      set_appreciation_qr: {
        Args: { _enabled: boolean; _regenerate: boolean; _staff_id: string }
        Returns: string
      }
      set_customer_delete_policy: {
        Args: { _business_id: string; _policy: string }
        Returns: undefined
      }
      setup_module_table: {
        Args: {
          _manage: string
          _number_kind?: string
          _number_prefix?: string
          _std?: boolean
          _t: string
          _view: string
        }
        Returns: undefined
      }
      shop_page: { Args: { _business_id: string }; Returns: Json }
      slot_capacity_for: {
        Args: { _business_id: string; _starts: string }
        Returns: number
      }
      smart_batch_edit: {
        Args: { _batch: string; _name: string; _notes: string }
        Returns: Json
      }
      smart_batch_manage: {
        Args: { _action: string; _batch: string }
        Returns: Json
      }
      smart_batch_revoke: {
        Args: { _action: string; _batch: string; _reason?: string }
        Returns: Json
      }
      smart_batch_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: number
          archived: number
          assigned: number
          batch_id: string
          deleted: number
          printed: number
          purged: number
          retired: number
          total: number
        }[]
      }
      smart_can: { Args: { _perm: string }; Returns: boolean }
      smart_codes_bulk: {
        Args: { _action: string; _ids: string[]; _reason?: string }
        Returns: Json
      }
      smart_codes_preview: { Args: { _ids: string[] }; Returns: Json }
      smart_connect_overview: { Args: { _since: string }; Returns: Json }
      soft_delete_business: {
        Args: { _business_id: string; _reason: string }
        Returns: undefined
      }
      staff_check_in: {
        Args: {
          _accuracy?: number
          _lat?: number
          _lng?: number
          _staff_id: string
        }
        Returns: {
          branch_id: string | null
          business_id: string
          check_in_at: string
          check_out_at: string | null
          created_at: string
          flags: string[]
          id: string
          in_accuracy_m: number | null
          in_distance_m: number | null
          in_lat: number | null
          in_lng: number | null
          in_qr_slot: number | null
          in_terminal_id: string | null
          out_accuracy_m: number | null
          out_distance_m: number | null
          out_lat: number | null
          out_lng: number | null
          out_qr_slot: number | null
          out_terminal_id: string | null
          review_note: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source: string
          staff_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "attendance_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_check_out: {
        Args: {
          _accuracy?: number
          _lat?: number
          _lng?: number
          _staff_id: string
        }
        Returns: {
          branch_id: string | null
          business_id: string
          check_in_at: string
          check_out_at: string | null
          created_at: string
          flags: string[]
          id: string
          in_accuracy_m: number | null
          in_distance_m: number | null
          in_lat: number | null
          in_lng: number | null
          in_qr_slot: number | null
          in_terminal_id: string | null
          out_accuracy_m: number | null
          out_distance_m: number | null
          out_lat: number | null
          out_lng: number | null
          out_qr_slot: number | null
          out_terminal_id: string | null
          review_note: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source: string
          staff_id: string
          work_date: string
        }
        SetofOptions: {
          from: "*"
          to: "attendance_records"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      staff_performance: {
        Args: { _business_id: string; _from: string; _to: string }
        Returns: {
          appreciation_avg: number
          appreciations: number
          days_present: number
          designation: string
          feedback_avg: number
          feedback_count: number
          flagged_days: number
          late_days: number
          name: string
          review_avg: number
          review_drafts: number
          staff_id: string
          status: string
        }[]
      }
      stock_for_items: {
        Args: {
          _business_id: string
          _items: Json
          _kind: string
          _ref: string
          _sign: number
          _warehouse: string
        }
        Returns: undefined
      }
      submit_affiliate_lead: {
        Args: {
          _business_name: string
          _category: string
          _city: string
          _contact_name: string
          _email: string
          _follow_up_on: string
          _notes: string
          _phone: string
          _state: string
          _website: string
          _whatsapp: string
        }
        Returns: string
      }
      submit_brand_enquiry: {
        Args: {
          _business: string
          _campaign: string
          _consent: boolean
          _email: string
          _interest: string
          _message: string
          _name: string
          _phone: string
        }
        Returns: undefined
      }
      submit_lead: {
        Args: {
          _answers: Json
          _business_id: string
          _campaign: string
          _consent: boolean
          _email: string
          _interest: string
          _message: string
          _name: string
          _page_id: string
          _phone: string
          _preferred_contact: string
          _preferred_time: string
          _source: string
          _visitor_hash: string
        }
        Returns: string
      }
      submit_staff_appreciation: {
        Args: {
          _ai_polished: boolean
          _code: string
          _contact_consent: boolean
          _customer_email: string
          _customer_name: string
          _customer_phone: string
          _entries: Json
          _reference: string
          _share_consent: boolean
          _visitor_hash: string
        }
        Returns: string
      }
      take_queue_token: {
        Args: {
          _business_id: string
          _counter: string
          _name?: string
          _phone?: string
        }
        Returns: Json
      }
      ticket_portal: { Args: { _token: string }; Returns: Json }
      ticket_portal_rate: {
        Args: { _comment: string; _csat: number; _token: string }
        Returns: undefined
      }
      ticket_portal_reply: {
        Args: { _body: string; _token: string }
        Returns: undefined
      }
      track_affiliate_click: {
        Args: { _code: string; _path?: string; _visitor: string }
        Returns: boolean
      }
      track_brand_event: {
        Args: { _campaign?: string; _kind: string; _page?: string }
        Returns: undefined
      }
      track_event: {
        Args: {
          _business_id: string
          _event: string
          _page_id?: string
          _source?: string
        }
        Returns: boolean
      }
      track_promotion_view: {
        Args: { _code: string; _source?: string; _visitor_hash: string }
        Returns: boolean
      }
      transfer_stock: {
        Args: {
          _from: string
          _note?: string
          _product: string
          _qty: number
          _to: string
        }
        Returns: undefined
      }
      update_affiliate_lead: {
        Args: {
          _admin_remark: string
          _affiliate_note: string
          _id: string
          _status: string
        }
        Returns: undefined
      }
      update_my_task: {
        Args: { _checklist: Json; _id: string; _status: string }
        Returns: undefined
      }
      view_as_active_for: { Args: { _business_id: string }; Returns: boolean }
      view_as_end: {
        Args: { _reason?: string; _session_id: string }
        Returns: undefined
      }
      view_as_start: {
        Args: {
          _actions: string[]
          _admin: string
          _business_id: string
          _ip: string
          _minutes: number
          _mode: string
          _reason: string
          _user_agent: string
        }
        Returns: string
      }
      visit_pack_public: { Args: { _code: string }; Returns: Json }
      visit_pack_redeem: {
        Args: {
          _code: string
          _note?: string
          _request_id: string
          _visits: number
        }
        Returns: Json
      }
      visit_pack_refund: {
        Args: { _amount: number; _code: string; _reason: string }
        Returns: Json
      }
      visit_pack_reverse: {
        Args: { _event_id: string; _reason: string }
        Returns: Json
      }
      visit_pack_sell: {
        Args: {
          _name: string
          _note?: string
          _phone: string
          _price?: number
          _program_id: string
        }
        Returns: Json
      }
      voucher_discount: {
        Args: { _business_id: string; _code: string; _order: number }
        Returns: number
      }
      wallet_account_data: { Args: { _id: string }; Returns: Json }
      wallet_adjust: {
        Args: {
          _amount_paise: number
          _business_id: string
          _credit_type: string
          _expires_at?: string
          _note: string
        }
        Returns: string
      }
      wallet_link_card: { Args: { _code: string }; Returns: Json }
      wallet_my_cards: { Args: Record<PropertyKey, never>; Returns: Json }
      wallet_unlink_card: { Args: { _code: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "user"
      smart_code_status:
        | "inactive"
        | "active"
        | "disabled"
        | "lost"
        | "damaged"
        | "replaced"
      subscription_status: "active" | "demo" | "expired" | "inactive"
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
      app_role: ["admin", "user"],
      smart_code_status: [
        "inactive",
        "active",
        "disabled",
        "lost",
        "damaged",
        "replaced",
      ],
      subscription_status: ["active", "demo", "expired", "inactive"],
    },
  },
} as const
