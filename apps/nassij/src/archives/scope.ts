// Queries using the common register must leave linked sporting evidence to its own access controls.
export const outsideSportDocuments = `NOT EXISTS (
  SELECT 1 FROM archive_file sf JOIN sport_record sr ON sr.file_id=sf.id WHERE sf.document_id=d.id)`;

export const outsideSportFiles = 'NOT EXISTS (SELECT 1 FROM sport_record sr WHERE sr.file_id=f.id)';
