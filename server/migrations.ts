import type { DatabaseSync } from 'node:sqlite'

export interface Migration {
  id: string
  sql: string
}

export const MIGRATIONS: Migration[] = [
  {
    id: '001_initial_cms_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS admin_roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_system INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admin_permissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS role_permissions (
        role_id INTEGER NOT NULL,
        permission_id INTEGER NOT NULL,
        PRIMARY KEY (role_id, permission_id),
        FOREIGN KEY (role_id) REFERENCES admin_roles(id) ON DELETE CASCADE,
        FOREIGN KEY (permission_id) REFERENCES admin_permissions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role_id INTEGER NOT NULL,
        job_title TEXT NOT NULL DEFAULT 'Administrator',
        avatar_url TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (role_id) REFERENCES admin_roles(id)
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        csrf_token TEXT NOT NULL,
        ip_address TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS website_pages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        page_type TEXT NOT NULL DEFAULT 'custom',
        description TEXT NOT NULL DEFAULT '',
        banner_image_url TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        meta_title TEXT NOT NULL DEFAULT '',
        meta_description TEXT NOT NULL DEFAULT '',
        meta_keywords TEXT NOT NULL DEFAULT '',
        canonical_url TEXT NOT NULL DEFAULT '',
        og_title TEXT NOT NULL DEFAULT '',
        og_description TEXT NOT NULL DEFAULT '',
        og_image TEXT NOT NULL DEFAULT '',
        robots TEXT NOT NULL DEFAULT 'index, follow',
        published_at TEXT,
        created_by INTEGER,
        updated_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
        FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS page_sections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        page_id INTEGER NOT NULL,
        section_key TEXT NOT NULL DEFAULT '',
        section_type TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        subtitle TEXT NOT NULL DEFAULT '',
        content_json TEXT NOT NULL DEFAULT '{}',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_visible INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (page_id) REFERENCES website_pages(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        service_type TEXT NOT NULL DEFAULT '',
        short_description TEXT NOT NULL DEFAULT '',
        full_description TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL DEFAULT '',
        target_url TEXT NOT NULL DEFAULT '',
        features_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS blog_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS blog_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        excerpt TEXT NOT NULL DEFAULT '',
        content_html TEXT NOT NULL DEFAULT '',
        featured_image_url TEXT NOT NULL DEFAULT '',
        category_id INTEGER,
        tags_json TEXT NOT NULL DEFAULT '[]',
        author_name TEXT NOT NULL DEFAULT '',
        author_role TEXT NOT NULL DEFAULT '',
        author_id INTEGER,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published')),
        scheduled_at TEXT,
        published_at TEXT,
        meta_title TEXT NOT NULL DEFAULT '',
        meta_description TEXT NOT NULL DEFAULT '',
        meta_keywords TEXT NOT NULL DEFAULT '',
        canonical_url TEXT NOT NULL DEFAULT '',
        og_title TEXT NOT NULL DEFAULT '',
        og_description TEXT NOT NULL DEFAULT '',
        og_image TEXT NOT NULL DEFAULT '',
        robots TEXT NOT NULL DEFAULT 'index, follow',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (category_id) REFERENCES blog_categories(id) ON DELETE SET NULL,
        FOREIGN KEY (author_id) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT NOT NULL UNIQUE,
        original_name TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        public_url TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        category TEXT NOT NULL DEFAULT 'general',
        alt_text TEXT NOT NULL DEFAULT '',
        uploaded_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (uploaded_by) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS testimonials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_name TEXT NOT NULL,
        client_role TEXT NOT NULL DEFAULT '',
        company_name TEXT NOT NULL DEFAULT '',
        quote TEXT NOT NULL,
        rating INTEGER NOT NULL DEFAULT 5,
        avatar_url TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS contact_enquiries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reference_id TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL DEFAULT 'shortlist_form',
        full_name TEXT NOT NULL,
        company_name TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        hiring_model TEXT NOT NULL DEFAULT '',
        required_skills TEXT NOT NULL DEFAULT '',
        positions TEXT NOT NULL DEFAULT '',
        details TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In Progress', 'Contacted', 'Completed', 'Closed')),
        assigned_to INTEGER,
        internal_notes TEXT NOT NULL DEFAULT '',
        notes_history_json TEXT NOT NULL DEFAULT '[]',
        crm_sync_status TEXT NOT NULL DEFAULT 'local',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (assigned_to) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS admin_activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id INTEGER,
        actor_name TEXT NOT NULL DEFAULT 'System',
        actor_email TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT NOT NULL DEFAULT '',
        details_json TEXT NOT NULL DEFAULT '{}',
        ip_address TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (actor_id) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS website_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL DEFAULT '{}',
        updated_by INTEGER,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_admin_sessions_token_hash ON admin_sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_admin_sessions_user_id ON admin_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_website_pages_slug ON website_pages(slug);
      CREATE INDEX IF NOT EXISTS idx_website_pages_status ON website_pages(status);
      CREATE INDEX IF NOT EXISTS idx_page_sections_page_order ON page_sections(page_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_services_status_order ON services(status, sort_order);
      CREATE INDEX IF NOT EXISTS idx_blog_posts_slug ON blog_posts(slug);
      CREATE INDEX IF NOT EXISTS idx_blog_posts_status ON blog_posts(status);
      CREATE INDEX IF NOT EXISTS idx_media_assets_category ON media_assets(category);
      CREATE INDEX IF NOT EXISTS idx_contact_enquiries_status ON contact_enquiries(status);
      CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created ON admin_activity_logs(created_at DESC);
    `
  },
  {
    id: '002_recruitment_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS job_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_ref_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        summary TEXT NOT NULL DEFAULT '',
        description_html TEXT NOT NULL DEFAULT '',
        client_name TEXT NOT NULL DEFAULT '',
        is_client_confidential INTEGER NOT NULL DEFAULT 1,
        category_id INTEGER,
        industry TEXT NOT NULL DEFAULT 'IT & Technology',
        job_function TEXT NOT NULL DEFAULT 'Engineering & Technical',
        location TEXT NOT NULL DEFAULT 'Coimbatore',
        country TEXT NOT NULL DEFAULT 'India',
        employment_type TEXT NOT NULL DEFAULT 'Full-time',
        experience_min REAL NOT NULL DEFAULT 0,
        experience_max REAL NOT NULL DEFAULT 0,
        salary_min REAL,
        salary_max REAL,
        salary_currency TEXT NOT NULL DEFAULT 'INR',
        skills_json TEXT NOT NULL DEFAULT '[]',
        qualifications TEXT NOT NULL DEFAULT '',
        responsibilities TEXT NOT NULL DEFAULT '',
        openings_count INTEGER NOT NULL DEFAULT 1,
        deadline TEXT,
        is_featured INTEGER NOT NULL DEFAULT 0,
        assigned_to INTEGER,
        seo_title TEXT NOT NULL DEFAULT '',
        seo_description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'published', 'closed', 'archived')),
        published_at TEXT,
        deleted_at TEXT,
        created_by INTEGER,
        updated_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (category_id) REFERENCES job_categories(id) ON DELETE SET NULL,
        FOREIGN KEY (assigned_to) REFERENCES admin_users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES admin_users(id) ON DELETE SET NULL,
        FOREIGN KEY (updated_by) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS candidate_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        current_location TEXT NOT NULL DEFAULT '',
        total_experience TEXT NOT NULL DEFAULT '',
        current_employer TEXT NOT NULL DEFAULT '',
        current_ctc TEXT NOT NULL DEFAULT '',
        expected_ctc TEXT NOT NULL DEFAULT '',
        notice_period TEXT NOT NULL DEFAULT '',
        linkedin_url TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS resume_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT NOT NULL UNIQUE,
        original_name TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        uploaded_by_ip TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS job_applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        application_ref TEXT NOT NULL UNIQUE,
        job_id INTEGER,
        candidate_id INTEGER NOT NULL,
        resume_id INTEGER,
        cover_letter TEXT NOT NULL DEFAULT '',
        preferred_function TEXT NOT NULL DEFAULT '',
        preferred_industry TEXT NOT NULL DEFAULT '',
        consent_privacy INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn')),
        assigned_to INTEGER,
        internal_notes TEXT NOT NULL DEFAULT '',
        notes_history_json TEXT NOT NULL DEFAULT '[]',
        crm_sync_status TEXT NOT NULL DEFAULT 'local',
        source TEXT NOT NULL DEFAULT 'careers_page',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL,
        FOREIGN KEY (candidate_id) REFERENCES candidate_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (resume_id) REFERENCES resume_assets(id) ON DELETE SET NULL,
        FOREIGN KEY (assigned_to) REFERENCES admin_users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS recruitment_assignments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL,
        admin_id INTEGER NOT NULL,
        assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(job_id, admin_id),
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
        FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_jobs_status_deleted ON jobs(status, deleted_at);
      CREATE INDEX IF NOT EXISTS idx_jobs_slug ON jobs(slug);
      CREATE INDEX IF NOT EXISTS idx_jobs_industry ON jobs(industry);
      CREATE INDEX IF NOT EXISTS idx_jobs_location ON jobs(location);
      CREATE INDEX IF NOT EXISTS idx_jobs_function ON jobs(job_function);
      CREATE INDEX IF NOT EXISTS idx_jobs_employment_type ON jobs(employment_type);
      CREATE INDEX IF NOT EXISTS idx_job_applications_job_id ON job_applications(job_id);
      CREATE INDEX IF NOT EXISTS idx_job_applications_status ON job_applications(status);
      CREATE INDEX IF NOT EXISTS idx_candidate_profiles_email ON candidate_profiles(email);
    `
  }
]

export function runMigrations(db: DatabaseSync): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  const applied = new Set<string>(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: string }>).map((r) => r.id)
  )
  const newlyApplied: string[] = []
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue
    db.exec('BEGIN')
    try {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(m.id)
      db.exec('COMMIT')
      newlyApplied.push(m.id)
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return newlyApplied
}
