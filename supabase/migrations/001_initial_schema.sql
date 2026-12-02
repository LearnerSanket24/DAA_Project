-- SmartVault PostgreSQL Schema & RLS Migration (v1.0)
-- Target: Supabase PostgreSQL + Private Storage Bucket

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User Quotas
CREATE TABLE IF NOT EXISTS public.user_quotas (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  quota_bytes BIGINT NOT NULL DEFAULT 104857600 CHECK (quota_bytes >= 0),
  used_bytes BIGINT NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Folders (owner-scoped tree)
CREATE TABLE IF NOT EXISTS public.folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, user_id)
);

-- 3. Physical Deduplicated Storage Objects
CREATE TABLE IF NOT EXISTS public.storage_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  original_bytes BIGINT NOT NULL CHECK (original_bytes >= 0),
  stored_bytes BIGINT NOT NULL CHECK (stored_bytes >= 0),
  codec TEXT NOT NULL CHECK (codec IN ('HUFFMAN', 'LZW', 'RLE', 'STORE')),
  format_version INTEGER NOT NULL DEFAULT 1,
  object_path TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ready' CHECK (state IN ('staging', 'ready', 'cleanup')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, sha256),
  UNIQUE (id, user_id)
);

-- 4. Logical Files
CREATE TABLE IF NOT EXISTS public.files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES public.folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
  current_version_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, user_id)
);

-- 5. Immutable File Versions
CREATE TABLE IF NOT EXISTS public.file_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  object_id UUID NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (file_id, version_number),
  UNIQUE (id, file_id, user_id),
  CONSTRAINT fv_file_owner_fk FOREIGN KEY (file_id, user_id)
    REFERENCES public.files(id, user_id) ON DELETE CASCADE,
  CONSTRAINT fv_object_owner_fk FOREIGN KEY (object_id, user_id)
    REFERENCES public.storage_objects(id, user_id)
);

-- Ensure current_version_id belongs to the same file and owner
ALTER TABLE public.files
  ADD CONSTRAINT files_current_version_fk
  FOREIGN KEY (current_version_id, id, user_id)
  REFERENCES public.file_versions(id, file_id, user_id)
  DEFERRABLE INITIALLY DEFERRED;

-- 6. Benchmarks / Algorithm Execution Telemetry
CREATE TABLE IF NOT EXISTS public.benchmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_id UUID REFERENCES public.files(id) ON DELETE SET NULL,
  version_id UUID REFERENCES public.file_versions(id) ON DELETE SET NULL,
  algorithm TEXT NOT NULL,
  input_size BIGINT NOT NULL CHECK (input_size >= 0),
  output_bytes BIGINT NOT NULL CHECK (output_bytes >= 0),
  duration_ms DOUBLE PRECISION NOT NULL CHECK (duration_ms >= 0),
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_folders_user_parent ON public.folders(user_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_files_user_folder ON public.files(user_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_versions_file ON public.file_versions(file_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_versions_object ON public.file_versions(object_id);
CREATE INDEX IF NOT EXISTS idx_benchmarks_user_time ON public.benchmarks(user_id, created_at DESC);

-- Enable Row-Level Security on all tables
ALTER TABLE public.user_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.benchmarks ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_quotas_owner ON public.user_quotas
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY folders_owner ON public.folders
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY storage_objects_owner ON public.storage_objects
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY files_owner ON public.files
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY file_versions_owner ON public.file_versions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY benchmarks_owner ON public.benchmarks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Private Storage Bucket (never public)
INSERT INTO storage.buckets (id, name, public)
VALUES ('smartvault-objects', 'smartvault-objects', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY smartvault_bucket_owner ON storage.objects
  FOR ALL
  USING (bucket_id = 'smartvault-objects' AND auth.uid()::text = (storage.foldername(name))[1])
  WITH CHECK (bucket_id = 'smartvault-objects' AND auth.uid()::text = (storage.foldername(name))[1]);

-- Atomic RPC: Commit new file upload with quota & deduplication safety
CREATE OR REPLACE FUNCTION public.commit_file_upload(
  p_user_id UUID,
  p_folder_id UUID,
  p_name TEXT,
  p_mime_type TEXT,
  p_sha256 TEXT,
  p_original_bytes BIGINT,
  p_stored_bytes BIGINT,
  p_codec TEXT,
  p_format_version INTEGER,
  p_object_path TEXT,
  p_max_files INTEGER,
  p_default_quota BIGINT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_quota BIGINT;
  v_used BIGINT;
  v_file_count INTEGER;
  v_obj_id UUID;
  v_dedup BOOLEAN := FALSE;
  v_file_id UUID := gen_random_uuid();
  v_ver_id UUID := gen_random_uuid();
BEGIN
  INSERT INTO public.user_quotas (user_id, quota_bytes, used_bytes)
  VALUES (p_user_id, p_default_quota, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT quota_bytes, used_bytes INTO v_quota, v_used
  FROM public.user_quotas
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_folder_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.folders WHERE id = p_folder_id AND user_id = p_user_id) THEN
      RAISE EXCEPTION 'FOLDER_NOT_FOUND';
    END IF;
  END IF;

  SELECT COUNT(*) INTO v_file_count FROM public.files WHERE user_id = p_user_id;
  IF v_file_count >= p_max_files THEN
    RAISE EXCEPTION 'FILE_LIMIT_EXCEEDED';
  END IF;

  SELECT id INTO v_obj_id
  FROM public.storage_objects
  WHERE user_id = p_user_id AND sha256 = p_sha256 AND state = 'ready';

  IF v_obj_id IS NOT NULL THEN
    v_dedup := TRUE;
  ELSE
    IF v_used + p_stored_bytes > v_quota THEN
      RAISE EXCEPTION 'QUOTA_EXCEEDED';
    END IF;

    INSERT INTO public.storage_objects (
      user_id, sha256, original_bytes, stored_bytes, codec, format_version, object_path, state
    )
    VALUES (
      p_user_id, p_sha256, p_original_bytes, p_stored_bytes, p_codec, p_format_version, p_object_path, 'ready'
    )
    ON CONFLICT (user_id, sha256) DO NOTHING
    RETURNING id INTO v_obj_id;

    IF v_obj_id IS NULL THEN
      SELECT id INTO v_obj_id
      FROM public.storage_objects
      WHERE user_id = p_user_id AND sha256 = p_sha256 AND state = 'ready';
      v_dedup := TRUE;
    ELSE
      UPDATE public.user_quotas
      SET used_bytes = used_bytes + p_stored_bytes, updated_at = NOW()
      WHERE user_id = p_user_id;
    END IF;
  END IF;

  INSERT INTO public.files (id, user_id, folder_id, name, current_version_id)
  VALUES (v_file_id, p_user_id, p_folder_id, p_name, NULL);

  INSERT INTO public.file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type)
  VALUES (v_ver_id, v_file_id, p_user_id, v_obj_id, 1, p_name, p_mime_type);

  UPDATE public.files SET current_version_id = v_ver_id WHERE id = v_file_id;

  RETURN jsonb_build_object(
    'file_id', v_file_id,
    'version_id', v_ver_id,
    'object_id', v_obj_id,
    'deduplicated', v_dedup
  );
END;
$$;

-- Atomic RPC: Commit new immutable version
CREATE OR REPLACE FUNCTION public.commit_file_version(
  p_user_id UUID,
  p_file_id UUID,
  p_original_filename TEXT,
  p_mime_type TEXT,
  p_sha256 TEXT,
  p_original_bytes BIGINT,
  p_stored_bytes BIGINT,
  p_codec TEXT,
  p_format_version INTEGER,
  p_object_path TEXT,
  p_default_quota BIGINT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_quota BIGINT;
  v_used BIGINT;
  v_obj_id UUID;
  v_dedup BOOLEAN := FALSE;
  v_next_ver INTEGER;
  v_ver_id UUID := gen_random_uuid();
BEGIN
  INSERT INTO public.user_quotas (user_id, quota_bytes, used_bytes)
  VALUES (p_user_id, p_default_quota, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT quota_bytes, used_bytes INTO v_quota, v_used
  FROM public.user_quotas
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT EXISTS (SELECT 1 FROM public.files WHERE id = p_file_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'FILE_NOT_FOUND';
  END IF;

  SELECT id INTO v_obj_id
  FROM public.storage_objects
  WHERE user_id = p_user_id AND sha256 = p_sha256 AND state = 'ready';

  IF v_obj_id IS NOT NULL THEN
    v_dedup := TRUE;
  ELSE
    IF v_used + p_stored_bytes > v_quota THEN
      RAISE EXCEPTION 'QUOTA_EXCEEDED';
    END IF;

    INSERT INTO public.storage_objects (
      user_id, sha256, original_bytes, stored_bytes, codec, format_version, object_path, state
    )
    VALUES (
      p_user_id, p_sha256, p_original_bytes, p_stored_bytes, p_codec, p_format_version, p_object_path, 'ready'
    )
    ON CONFLICT (user_id, sha256) DO NOTHING
    RETURNING id INTO v_obj_id;

    IF v_obj_id IS NULL THEN
      SELECT id INTO v_obj_id
      FROM public.storage_objects
      WHERE user_id = p_user_id AND sha256 = p_sha256 AND state = 'ready';
      v_dedup := TRUE;
    ELSE
      UPDATE public.user_quotas
      SET used_bytes = used_bytes + p_stored_bytes, updated_at = NOW()
      WHERE user_id = p_user_id;
    END IF;
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_ver
  FROM public.file_versions
  WHERE file_id = p_file_id;

  INSERT INTO public.file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type)
  VALUES (v_ver_id, p_file_id, p_user_id, v_obj_id, v_next_ver, p_original_filename, p_mime_type);

  UPDATE public.files SET current_version_id = v_ver_id, updated_at = NOW() WHERE id = p_file_id;

  RETURN jsonb_build_object('version_id', v_ver_id, 'deduplicated', v_dedup);
END;
$$;

-- Atomic RPC: Restore historical version as new current version
CREATE OR REPLACE FUNCTION public.restore_file_version(
  p_user_id UUID,
  p_file_id UUID,
  p_version_id UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_obj_id UUID;
  v_filename TEXT;
  v_mime TEXT;
  v_next_ver INTEGER;
  v_new_ver_id UUID := gen_random_uuid();
BEGIN
  SELECT object_id, original_filename, mime_type
  INTO v_obj_id, v_filename, v_mime
  FROM public.file_versions
  WHERE id = p_version_id AND file_id = p_file_id AND user_id = p_user_id;

  IF v_obj_id IS NULL THEN
    RAISE EXCEPTION 'VERSION_NOT_FOUND';
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_ver
  FROM public.file_versions
  WHERE file_id = p_file_id;

  INSERT INTO public.file_versions (id, file_id, user_id, object_id, version_number, original_filename, mime_type)
  VALUES (v_new_ver_id, p_file_id, p_user_id, v_obj_id, v_next_ver, v_filename, v_mime);

  UPDATE public.files SET current_version_id = v_new_ver_id, updated_at = NOW() WHERE id = p_file_id;
  RETURN v_new_ver_id;
END;
$$;

-- Atomic RPC: Delete files/folders and prune unreferenced physical objects
CREATE OR REPLACE FUNCTION public.delete_subtree_and_prune(
  p_user_id UUID,
  p_folder_ids UUID[],
  p_file_ids UUID[]
) RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_candidate_objects UUID[];
  v_removed_paths TEXT[] := '{}';
  v_reclaimed BIGINT := 0;
  v_obj RECORD;
BEGIN
  SELECT ARRAY_AGG(DISTINCT object_id) INTO v_candidate_objects
  FROM public.file_versions
  WHERE user_id = p_user_id AND file_id = ANY(p_file_ids);

  DELETE FROM public.files WHERE user_id = p_user_id AND id = ANY(p_file_ids);
  DELETE FROM public.folders WHERE user_id = p_user_id AND id = ANY(p_folder_ids);

  IF v_candidate_objects IS NOT NULL THEN
    FOR v_obj IN
      SELECT so.id, so.object_path, so.stored_bytes
      FROM public.storage_objects so
      WHERE so.user_id = p_user_id
        AND so.id = ANY(v_candidate_objects)
        AND NOT EXISTS (
          SELECT 1 FROM public.file_versions fv WHERE fv.object_id = so.id
        )
    LOOP
      DELETE FROM public.storage_objects WHERE id = v_obj.id;
      v_removed_paths := array_append(v_removed_paths, v_obj.object_path);
      v_reclaimed := v_reclaimed + v_obj.stored_bytes;
    END LOOP;
  END IF;

  IF v_reclaimed > 0 THEN
    UPDATE public.user_quotas
    SET used_bytes = GREATEST(0, used_bytes - v_reclaimed), updated_at = NOW()
    WHERE user_id = p_user_id;
  END IF;

  RETURN v_removed_paths;
END;
$$;
