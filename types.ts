export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export type FileCategory = 'photo' | 'pdf';

export interface ManagedFile {
  id: string;
  customName: string;
  originalName: string;
  mimeType: string;
  extension: 'jpg' | 'jpeg' | 'png' | 'webp' | 'pdf';
  fileType: FileCategory;
  sizeBytes: number;
  isFavorite: boolean;
  isTrashed: boolean;
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryStats {
  totalActive: number;
  photoCount: number;
  pdfCount: number;
  favoriteCount: number;
  trashCount: number;
  totalBytes: number;
  photoBytes: number;
  pdfBytes: number;
}

export type SidebarView =
  | 'dashboard'
  | 'all'
  | 'photos'
  | 'pdfs'
  | 'favorites'
  | 'trash';

export type TypeFilter = 'all' | 'photo' | 'pdf';

export type SortField = 'date' | 'name';
export type SortOrder = 'asc' | 'desc';

export type LayoutMode = 'grid' | 'list';
