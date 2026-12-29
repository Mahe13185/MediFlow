export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      appointment_events: {
        Row: {
          actor_id: string;
          actor_role: string;
          appointment_id: string;
          created_at: string;
          event_type: string;
          from_status: string | null;
          id: string;
          metadata: NonNullable<Json>;
          reason: string | null;
          to_status: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          actor_role: string;
          appointment_id: string;
          created_at?: string;
          event_type: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          reason?: string | null;
          to_status?: string | null;
        };
        Update: {
          actor_id?: string;
          actor_role?: string;
          appointment_id?: string;
          created_at?: string;
          event_type?: string;
          from_status?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          reason?: string | null;
          to_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'appointment_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointment_events_appointment_id_fkey';
            columns: ['appointment_id'];
            isOneToOne: false;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
        ];
      };
      appointments: {
        Row: {
          appointment_code: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot: number;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancelled_by_role: string | null;
          created_at: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id: string;
          idempotency_key: string | null;
          original_appointment_id: string | null;
          patient_id: string;
          patient_reschedule_count: number;
          reason_for_visit: string | null;
          reassignment_resolved_at: string | null;
          request_fingerprint: string | null;
          requires_reassignment: boolean;
          rescheduled_from_id: string | null;
          rescheduled_to_id: string | null;
          slot_end: string;
          slot_start: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_code?: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot?: number;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancelled_by_role?: string | null;
          created_at?: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id?: string;
          idempotency_key?: string | null;
          original_appointment_id?: string | null;
          patient_id: string;
          patient_reschedule_count?: number;
          reason_for_visit?: string | null;
          reassignment_resolved_at?: string | null;
          request_fingerprint?: string | null;
          requires_reassignment?: boolean;
          rescheduled_from_id?: string | null;
          rescheduled_to_id?: string | null;
          slot_end: string;
          slot_start: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          appointment_code?: string;
          blocked_range?: unknown;
          booked_by?: string;
          booking_source?: string;
          buffer_minutes_snapshot?: number;
          cancellation_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          cancelled_by_role?: string | null;
          created_at?: string;
          department_id?: string;
          doctor_id?: string;
          duration_minutes?: number;
          id?: string;
          idempotency_key?: string | null;
          original_appointment_id?: string | null;
          patient_id?: string;
          patient_reschedule_count?: number;
          reason_for_visit?: string | null;
          reassignment_resolved_at?: string | null;
          request_fingerprint?: string | null;
          requires_reassignment?: boolean;
          rescheduled_from_id?: string | null;
          rescheduled_to_id?: string | null;
          slot_end?: string;
          slot_start?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'appointments_booked_by_fkey';
            columns: ['booked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_cancelled_by_fkey';
            columns: ['cancelled_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'public_departments_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_original_appointment_id_fkey';
            columns: ['original_appointment_id'];
            isOneToOne: false;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_rescheduled_from_id_fkey';
            columns: ['rescheduled_from_id'];
            isOneToOne: true;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'appointments_rescheduled_to_id_fkey';
            columns: ['rescheduled_to_id'];
            isOneToOne: true;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_role: string;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          id: string;
          ip_address: unknown;
          metadata: NonNullable<Json>;
          patient_id: string | null;
          summary: string;
          user_agent: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_role: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          ip_address?: unknown;
          metadata?: NonNullable<Json>;
          patient_id?: string | null;
          summary: string;
          user_agent?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_role?: string;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          ip_address?: unknown;
          metadata?: NonNullable<Json>;
          patient_id?: string | null;
          summary?: string;
          user_agent?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'audit_logs_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audit_logs_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audit_logs_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
        ];
      };
      departments: {
        Row: {
          created_at: string;
          description: string | null;
          display_order: number;
          id: string;
          is_active: boolean;
          name: string;
          slug: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          display_order?: number;
          id?: string;
          is_active?: boolean;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          display_order?: number;
          id?: string;
          is_active?: boolean;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      doctor_applications: {
        Row: {
          applicant_email: string;
          bio: string | null;
          created_at: string;
          created_doctor_id: string | null;
          credential_proof_paths: string[] | null;
          department_id: string | null;
          experience_years: number;
          full_name: string;
          id: string;
          license_number: string;
          phone: string;
          profile_photo_path: string | null;
          qualifications: string;
          rejection_reason: string | null;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          specialty: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          applicant_email: string;
          bio?: string | null;
          created_at?: string;
          created_doctor_id?: string | null;
          credential_proof_paths?: string[] | null;
          department_id?: string | null;
          experience_years?: number;
          full_name: string;
          id?: string;
          license_number: string;
          phone: string;
          profile_photo_path?: string | null;
          qualifications: string;
          rejection_reason?: string | null;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          specialty: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          applicant_email?: string;
          bio?: string | null;
          created_at?: string;
          created_doctor_id?: string | null;
          credential_proof_paths?: string[] | null;
          department_id?: string | null;
          experience_years?: number;
          full_name?: string;
          id?: string;
          license_number?: string;
          phone?: string;
          profile_photo_path?: string | null;
          qualifications?: string;
          rejection_reason?: string | null;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          specialty?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_applications_created_doctor_fk';
            columns: ['created_doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_applications_created_doctor_fk';
            columns: ['created_doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_applications_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_applications_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'public_departments_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_applications_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      doctor_profile_change_requests: {
        Row: {
          created_at: string;
          doctor_id: string;
          id: string;
          proposed_license_number: string | null;
          proposed_qualifications: string | null;
          proposed_specialty: string | null;
          reason: string | null;
          requested_by: string;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          doctor_id: string;
          id?: string;
          proposed_license_number?: string | null;
          proposed_qualifications?: string | null;
          proposed_specialty?: string | null;
          reason?: string | null;
          requested_by: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          doctor_id?: string;
          id?: string;
          proposed_license_number?: string | null;
          proposed_qualifications?: string | null;
          proposed_specialty?: string | null;
          reason?: string | null;
          requested_by?: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_profile_change_requests_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_profile_change_requests_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_profile_change_requests_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_profile_change_requests_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      doctor_schedules: {
        Row: {
          created_at: string;
          day_of_week: number;
          doctor_id: string;
          effective_from: string;
          effective_until: string | null;
          end_time: string;
          id: string;
          is_active: boolean;
          start_time: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day_of_week: number;
          doctor_id: string;
          effective_from?: string;
          effective_until?: string | null;
          end_time: string;
          id?: string;
          is_active?: boolean;
          start_time: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          day_of_week?: number;
          doctor_id?: string;
          effective_from?: string;
          effective_until?: string | null;
          end_time?: string;
          id?: string;
          is_active?: boolean;
          start_time?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_schedules_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_schedules_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
        ];
      };
      doctor_unavailability: {
        Row: {
          cancelled_at: string | null;
          created_at: string;
          created_by: string;
          doctor_id: string | null;
          ends_at: string;
          id: string;
          reason: string | null;
          starts_at: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by: string;
          doctor_id?: string | null;
          ends_at: string;
          id?: string;
          reason?: string | null;
          starts_at: string;
          type: string;
        };
        Update: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string;
          doctor_id?: string | null;
          ends_at?: string;
          id?: string;
          reason?: string | null;
          starts_at?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_unavailability_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_unavailability_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctor_unavailability_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
        ];
      };
      doctors: {
        Row: {
          accepts_bookings: boolean;
          bio: string | null;
          buffer_minutes: number;
          created_at: string;
          deactivated_at: string | null;
          deactivated_by: string | null;
          deactivation_reason: string | null;
          department_id: string;
          doctor_code: string;
          experience_years: number;
          id: string;
          license_number: string;
          offered_durations_minutes: number[];
          profile_id: string;
          profile_photo_path: string | null;
          qualifications: string;
          specialty: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accepts_bookings?: boolean;
          bio?: string | null;
          buffer_minutes?: number;
          created_at?: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          department_id: string;
          doctor_code?: string;
          experience_years?: number;
          id?: string;
          license_number: string;
          offered_durations_minutes?: number[];
          profile_id: string;
          profile_photo_path?: string | null;
          qualifications: string;
          specialty: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          accepts_bookings?: boolean;
          bio?: string | null;
          buffer_minutes?: number;
          created_at?: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          department_id?: string;
          doctor_code?: string;
          experience_years?: number;
          id?: string;
          license_number?: string;
          offered_durations_minutes?: number[];
          profile_id?: string;
          profile_photo_path?: string | null;
          qualifications?: string;
          specialty?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctors_deactivated_by_fkey';
            columns: ['deactivated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctors_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctors_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'public_departments_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctors_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      documents: {
        Row: {
          appointment_id: string | null;
          category: string;
          created_at: string;
          document_source: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          original_filename: string;
          patient_id: string;
          removed_at: string | null;
          removed_by: string | null;
          sha256_checksum: string | null;
          storage_bucket: string;
          storage_path: string;
          title: string;
          updated_at: string;
          upload_status: string;
          uploaded_by: string;
          uploaded_by_role: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_id?: string | null;
          category: string;
          created_at?: string;
          document_source?: string;
          file_size_bytes: number;
          id?: string;
          mime_type: string;
          original_filename: string;
          patient_id: string;
          removed_at?: string | null;
          removed_by?: string | null;
          sha256_checksum?: string | null;
          storage_bucket?: string;
          storage_path: string;
          title: string;
          updated_at?: string;
          upload_status?: string;
          uploaded_by: string;
          uploaded_by_role: string;
        };
        Update: {
          appointment_id?: string | null;
          category?: string;
          created_at?: string;
          document_source?: string;
          file_size_bytes?: number;
          id?: string;
          mime_type?: string;
          original_filename?: string;
          patient_id?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          sha256_checksum?: string | null;
          storage_bucket?: string;
          storage_path?: string;
          title?: string;
          updated_at?: string;
          upload_status?: string;
          uploaded_by?: string;
          uploaded_by_role?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'documents_appointment_id_fkey';
            columns: ['appointment_id'];
            isOneToOne: false;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'documents_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'documents_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'documents_removed_by_fkey';
            columns: ['removed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'documents_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      hospital_settings: {
        Row: {
          allowed_document_mime_types: string[];
          default_buffer_minutes: number;
          doctor_post_consult_access_days: number | null;
          hospital_name: string;
          id: number;
          max_booking_horizon_days: number;
          max_document_size_bytes: number;
          max_patient_reschedules: number;
          min_booking_lead_minutes: number;
          open_days_of_week: number[];
          operating_end_time: string;
          operating_start_time: string;
          patient_change_cutoff_hours: number;
          slot_grid_minutes: number;
          timezone: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          allowed_document_mime_types?: string[];
          default_buffer_minutes?: number;
          doctor_post_consult_access_days?: number | null;
          hospital_name?: string;
          id?: number;
          max_booking_horizon_days?: number;
          max_document_size_bytes?: number;
          max_patient_reschedules?: number;
          min_booking_lead_minutes?: number;
          open_days_of_week?: number[];
          operating_end_time?: string;
          operating_start_time?: string;
          patient_change_cutoff_hours?: number;
          slot_grid_minutes?: number;
          timezone?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          allowed_document_mime_types?: string[];
          default_buffer_minutes?: number;
          doctor_post_consult_access_days?: number | null;
          hospital_name?: string;
          id?: number;
          max_booking_horizon_days?: number;
          max_document_size_bytes?: number;
          max_patient_reschedules?: number;
          min_booking_lead_minutes?: number;
          open_days_of_week?: number[];
          operating_end_time?: string;
          operating_start_time?: string;
          patient_change_cutoff_hours?: number;
          slot_grid_minutes?: number;
          timezone?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          appointment_id: string | null;
          attempt_count: number;
          channel: string;
          created_at: string;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          last_provider_event_at: string | null;
          last_webhook_event_id: string | null;
          lock_token: string | null;
          locked_at: string | null;
          max_attempts: number;
          next_attempt_at: string;
          patient_id: string | null;
          payload: NonNullable<Json>;
          provider_message_id: string | null;
          recipient_email: string;
          recipient_profile_id: string | null;
          scheduled_for: string;
          sent_at: string | null;
          status: string;
          template_key: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          appointment_id?: string | null;
          attempt_count?: number;
          channel?: string;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          last_error?: string | null;
          last_provider_event_at?: string | null;
          last_webhook_event_id?: string | null;
          lock_token?: string | null;
          locked_at?: string | null;
          max_attempts?: number;
          next_attempt_at?: string;
          patient_id?: string | null;
          payload?: NonNullable<Json>;
          provider_message_id?: string | null;
          recipient_email: string;
          recipient_profile_id?: string | null;
          scheduled_for?: string;
          sent_at?: string | null;
          status?: string;
          template_key: string;
          updated_at?: string;
        };
        Update: {
          appointment_id?: string | null;
          attempt_count?: number;
          channel?: string;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          last_error?: string | null;
          last_provider_event_at?: string | null;
          last_webhook_event_id?: string | null;
          lock_token?: string | null;
          locked_at?: string | null;
          max_attempts?: number;
          next_attempt_at?: string;
          patient_id?: string | null;
          payload?: NonNullable<Json>;
          provider_message_id?: string | null;
          recipient_email?: string;
          recipient_profile_id?: string | null;
          scheduled_for?: string;
          sent_at?: string | null;
          status?: string;
          template_key?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_appointment_id_fkey';
            columns: ['appointment_id'];
            isOneToOne: false;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_recipient_profile_id_fkey';
            columns: ['recipient_profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      patient_account_access: {
        Row: {
          adulthood_transition_date: string | null;
          authorization_type: string;
          can_book: boolean;
          can_manage_documents: boolean;
          can_view_records: boolean;
          created_at: string;
          granted_at: string;
          granted_by: string | null;
          id: string;
          is_primary: boolean;
          patient_id: string;
          profile_id: string;
          relationship: string;
          revocation_reason: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          adulthood_transition_date?: string | null;
          authorization_type?: string;
          can_book?: boolean;
          can_manage_documents?: boolean;
          can_view_records?: boolean;
          created_at?: string;
          granted_at?: string;
          granted_by?: string | null;
          id?: string;
          is_primary?: boolean;
          patient_id: string;
          profile_id: string;
          relationship: string;
          revocation_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          adulthood_transition_date?: string | null;
          authorization_type?: string;
          can_book?: boolean;
          can_manage_documents?: boolean;
          can_view_records?: boolean;
          created_at?: string;
          granted_at?: string;
          granted_by?: string | null;
          id?: string;
          is_primary?: boolean;
          patient_id?: string;
          profile_id?: string;
          relationship?: string;
          revocation_reason?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'patient_account_access_granted_by_fkey';
            columns: ['granted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_account_access_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_account_access_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_account_access_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_account_access_revoked_by_fkey';
            columns: ['revoked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      patient_identity_change_requests: {
        Row: {
          created_at: string;
          current_value: string;
          field_name: string;
          id: string;
          patient_id: string;
          reason: string;
          requested_by: string;
          requested_value: string;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          supporting_info: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          current_value: string;
          field_name: string;
          id?: string;
          patient_id: string;
          reason: string;
          requested_by: string;
          requested_value: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          supporting_info?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          current_value?: string;
          field_name?: string;
          id?: string;
          patient_id?: string;
          reason?: string;
          requested_by?: string;
          requested_value?: string;
          review_notes?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          supporting_info?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'patient_identity_change_requests_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'helpdesk_patient_summary_view';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_identity_change_requests_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_identity_change_requests_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patient_identity_change_requests_reviewed_by_fkey';
            columns: ['reviewed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      patients: {
        Row: {
          address_line1: string | null;
          address_line2: string | null;
          blood_group: string | null;
          city: string | null;
          consent_version: string | null;
          consented_at: string | null;
          created_at: string;
          created_by: string | null;
          date_of_birth: string;
          deactivated_at: string | null;
          deactivated_by: string | null;
          email: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          full_legal_name: string;
          gender: string | null;
          id: string;
          is_active: boolean;
          is_email_notifications_enabled: boolean;
          mobile_number: string;
          patient_code: string;
          postal_code: string | null;
          state: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_line1?: string | null;
          address_line2?: string | null;
          blood_group?: string | null;
          city?: string | null;
          consent_version?: string | null;
          consented_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          date_of_birth: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          email?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          full_legal_name: string;
          gender?: string | null;
          id?: string;
          is_active?: boolean;
          is_email_notifications_enabled?: boolean;
          mobile_number: string;
          patient_code?: string;
          postal_code?: string | null;
          state?: string | null;
          updated_at?: string;
        };
        Update: {
          address_line1?: string | null;
          address_line2?: string | null;
          blood_group?: string | null;
          city?: string | null;
          consent_version?: string | null;
          consented_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          date_of_birth?: string;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          email?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          full_legal_name?: string;
          gender?: string | null;
          id?: string;
          is_active?: boolean;
          is_email_notifications_enabled?: boolean;
          mobile_number?: string;
          patient_code?: string;
          postal_code?: string | null;
          state?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'patients_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'patients_deactivated_by_fkey';
            columns: ['deactivated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string;
          email_verified_at: string | null;
          full_name: string;
          id: string;
          is_active: boolean;
          phone: string | null;
          role: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          email_verified_at?: string | null;
          full_name: string;
          id: string;
          is_active?: boolean;
          phone?: string | null;
          role: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          email_verified_at?: string | null;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          phone?: string | null;
          role?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      resolution_tasks: {
        Row: {
          admin_confirmed_at: string | null;
          admin_confirmed_by: string | null;
          appointment_id: string;
          assigned_to: string | null;
          created_at: string;
          id: string;
          patient_responded_at: string | null;
          patient_response_note: string | null;
          proposed_doctor_id: string | null;
          proposed_duration_minutes: number | null;
          proposed_slot_start: string | null;
          resolved_at: string | null;
          status: string;
          trigger_type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_confirmed_at?: string | null;
          admin_confirmed_by?: string | null;
          appointment_id: string;
          assigned_to?: string | null;
          created_at?: string;
          id?: string;
          patient_responded_at?: string | null;
          patient_response_note?: string | null;
          proposed_doctor_id?: string | null;
          proposed_duration_minutes?: number | null;
          proposed_slot_start?: string | null;
          resolved_at?: string | null;
          status?: string;
          trigger_type: string;
          updated_at?: string;
        };
        Update: {
          admin_confirmed_at?: string | null;
          admin_confirmed_by?: string | null;
          appointment_id?: string;
          assigned_to?: string | null;
          created_at?: string;
          id?: string;
          patient_responded_at?: string | null;
          patient_response_note?: string | null;
          proposed_doctor_id?: string | null;
          proposed_duration_minutes?: number | null;
          proposed_slot_start?: string | null;
          resolved_at?: string | null;
          status?: string;
          trigger_type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'resolution_tasks_admin_confirmed_by_fkey';
            columns: ['admin_confirmed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'resolution_tasks_appointment_id_fkey';
            columns: ['appointment_id'];
            isOneToOne: false;
            referencedRelation: 'appointments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'resolution_tasks_assigned_to_fkey';
            columns: ['assigned_to'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'resolution_tasks_proposed_doctor_id_fkey';
            columns: ['proposed_doctor_id'];
            isOneToOne: false;
            referencedRelation: 'doctors';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'resolution_tasks_proposed_doctor_id_fkey';
            columns: ['proposed_doctor_id'];
            isOneToOne: false;
            referencedRelation: 'public_doctors_view';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      helpdesk_patient_summary_view: {
        Row: {
          created_at: string;
          date_of_birth: string;
          email: string | null;
          full_legal_name: string;
          id: string;
          is_active: boolean;
          is_email_notifications_enabled: boolean;
          mobile_number: string;
          patient_code: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          date_of_birth?: string | null;
          email?: string | null;
          full_legal_name?: string | null;
          id?: string | null;
          is_active?: boolean | null;
          is_email_notifications_enabled?: boolean | null;
          mobile_number?: string | null;
          patient_code?: string | null;
        };
        Update: {
          created_at?: string | null;
          date_of_birth?: string | null;
          email?: string | null;
          full_legal_name?: string | null;
          id?: string | null;
          is_active?: boolean | null;
          is_email_notifications_enabled?: boolean | null;
          mobile_number?: string | null;
          patient_code?: string | null;
        };
        Relationships: [];
      };
      public_departments_view: {
        Row: {
          description: string | null;
          display_order: number;
          id: string;
          name: string;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          display_order?: number | null;
          id?: string | null;
          name?: string | null;
          slug?: string | null;
        };
        Update: {
          description?: string | null;
          display_order?: number | null;
          id?: string | null;
          name?: string | null;
          slug?: string | null;
        };
        Relationships: [];
      };
      public_doctors_view: {
        Row: {
          bio: string | null;
          department_id: string;
          experience_years: number;
          full_name: string;
          id: string;
          offered_durations_minutes: number[];
          profile_photo_path: string | null;
          qualifications: string;
          specialty: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'doctors_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'departments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'doctors_department_id_fkey';
            columns: ['department_id'];
            isOneToOne: false;
            referencedRelation: 'public_departments_view';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Functions: {
      book_appointment: {
        Args: {
          p_doctor_id: string;
          p_duration_minutes: number;
          p_idempotency_key?: string;
          p_patient_id: string;
          p_reason_for_visit?: string;
          p_slot_start: string;
        };
        Returns: {
          appointment_code: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot: number;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancelled_by_role: string | null;
          created_at: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id: string;
          idempotency_key: string | null;
          original_appointment_id: string | null;
          patient_id: string;
          patient_reschedule_count: number;
          reason_for_visit: string | null;
          reassignment_resolved_at: string | null;
          request_fingerprint: string | null;
          requires_reassignment: boolean;
          rescheduled_from_id: string | null;
          rescheduled_to_id: string | null;
          slot_end: string;
          slot_start: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'appointments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_appointment: {
        Args: { p_appointment_id: string; p_reason?: string };
        Returns: {
          appointment_code: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot: number;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancelled_by_role: string | null;
          created_at: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id: string;
          idempotency_key: string | null;
          original_appointment_id: string | null;
          patient_id: string;
          patient_reschedule_count: number;
          reason_for_visit: string | null;
          reassignment_resolved_at: string | null;
          request_fingerprint: string | null;
          requires_reassignment: boolean;
          rescheduled_from_id: string | null;
          rescheduled_to_id: string | null;
          slot_end: string;
          slot_start: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'appointments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_patient_registration: {
        Args: {
          p_address_line1?: string;
          p_address_line2?: string;
          p_blood_group?: string;
          p_city?: string;
          p_date_of_birth: string;
          p_emergency_contact_name?: string;
          p_emergency_contact_phone?: string;
          p_full_legal_name: string;
          p_gender?: string;
          p_mobile_number: string;
          p_postal_code?: string;
          p_state?: string;
        };
        Returns: {
          address_line1: string | null;
          address_line2: string | null;
          blood_group: string | null;
          city: string | null;
          consent_version: string | null;
          consented_at: string | null;
          created_at: string;
          created_by: string | null;
          date_of_birth: string;
          deactivated_at: string | null;
          deactivated_by: string | null;
          email: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          full_legal_name: string;
          gender: string | null;
          id: string;
          is_active: boolean;
          is_email_notifications_enabled: boolean;
          mobile_number: string;
          patient_code: string;
          postal_code: string | null;
          state: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'patients';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      deactivate_doctor: { Args: { p_doctor_id: string; p_reason: string }; Returns: number };
      get_available_slots: {
        Args: {
          p_doctor_id: string;
          p_duration_minutes: number;
          p_from_date: string;
          p_to_date: string;
        };
        Returns: {
          slot_end: string;
          slot_start: string;
        }[];
      };
      get_my_account_context: { Args: Record<PropertyKey, never>; Returns: Json };
      get_my_patient_profile: { Args: Record<PropertyKey, never>; Returns: Json };
      reschedule_appointment: {
        Args: {
          p_appointment_id: string;
          p_duration_minutes?: number;
          p_idempotency_key?: string;
          p_new_doctor_id?: string;
          p_new_slot_start: string;
          p_reason?: string;
        };
        Returns: {
          appointment_code: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot: number;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancelled_by_role: string | null;
          created_at: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id: string;
          idempotency_key: string | null;
          original_appointment_id: string | null;
          patient_id: string;
          patient_reschedule_count: number;
          reason_for_visit: string | null;
          reassignment_resolved_at: string | null;
          request_fingerprint: string | null;
          requires_reassignment: boolean;
          rescheduled_from_id: string | null;
          rescheduled_to_id: string | null;
          slot_end: string;
          slot_start: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'appointments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      show_limit: { Args: Record<PropertyKey, never>; Returns: number };
      show_trgm: { Args: { '': string }; Returns: string[] };
      submit_patient_identity_change_request: {
        Args: {
          p_field_name: string;
          p_reason: string;
          p_requested_value: string;
          p_supporting_info?: string;
        };
        Returns: {
          created_at: string;
          current_value: string;
          field_name: string;
          id: string;
          patient_id: string;
          reason: string;
          requested_by: string;
          requested_value: string;
          review_notes: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          supporting_info: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'patient_identity_change_requests';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      transition_appointment_status: {
        Args: { p_appointment_id: string; p_new_status: string; p_reason?: string };
        Returns: {
          appointment_code: string;
          blocked_range: unknown;
          booked_by: string;
          booking_source: string;
          buffer_minutes_snapshot: number;
          cancellation_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          cancelled_by_role: string | null;
          created_at: string;
          department_id: string;
          doctor_id: string;
          duration_minutes: number;
          id: string;
          idempotency_key: string | null;
          original_appointment_id: string | null;
          patient_id: string;
          patient_reschedule_count: number;
          reason_for_visit: string | null;
          reassignment_resolved_at: string | null;
          request_fingerprint: string | null;
          requires_reassignment: boolean;
          rescheduled_from_id: string | null;
          rescheduled_to_id: string | null;
          slot_end: string;
          slot_start: string;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'appointments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_doctor_schedule: {
        Args: {
          p_is_active?: boolean;
          p_new_end_time: string;
          p_new_start_time: string;
          p_schedule_id: string;
        };
        Returns: {
          created_at: string;
          day_of_week: number;
          doctor_id: string;
          effective_from: string;
          effective_until: string | null;
          end_time: string;
          id: string;
          is_active: boolean;
          start_time: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'doctor_schedules';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      update_my_patient_profile: {
        Args: {
          p_address_line1?: string;
          p_address_line2?: string;
          p_blood_group?: string;
          p_city?: string;
          p_emergency_contact_name?: string;
          p_emergency_contact_phone?: string;
          p_gender?: string;
          p_mobile_number: string;
          p_postal_code?: string;
          p_state?: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
