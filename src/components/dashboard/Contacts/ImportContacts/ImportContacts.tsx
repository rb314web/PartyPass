import { tr } from '../../../../i18n/tr';
import { queryKeys } from '../../../../config/queryClient';
import type { Contact } from '../../../../types';
import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload,
  FileText,
  AlertCircle,
  CheckCircle,
  ArrowLeft,
  Download,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { ContactService } from '../../../../services/firebase/contactService';

import PageHeader from '../../../common/PageHeader/PageHeader';
import { decodeCsv, previewCsv } from '../contactCsv';
import { useQueryClient } from '@tanstack/react-query';
import {
  getPlanLimits,
  PlanType,
} from '../../../../services/firebase/planLimitsService';
import './ImportContacts.scss';

interface ImportError {
  row: number;
  message: string;
  data?: any;
}

const ImportContacts: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();

  const [file, changeFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<
    Awaited<ReturnType<typeof previewCsv>>
  >([]);
  const [problem, setProblem] = useState('');
  const [progress, setProgress] = useState(0);
  const [previewPage, setPreviewPage] = useState(0);
  const ready = preview.filter(row => !row.error);
  const setFile = useCallback((value: File | null) => {
    setPreview([]);
    setPreviewPage(0);
    setProblem('');
    setProgress(0);
    if (
      value &&
      (!value.name.toLowerCase().endsWith('.csv') ||
        value.size > 5 * 1024 * 1024)
    ) {
      changeFile(null);
      setProblem(tr('Wybierz plik CSV o rozmiarze do 5 MB.'));
      return;
    }
    changeFile(value);
  }, []);
  const [isImporting, setIsImporting] = useState(false);
  const [importResults, setImportResults] = useState<{
    success: number;
    errors: ImportError[];
    total: number;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);

      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        const droppedFile = e.dataTransfer.files[0];
        setFile(droppedFile);
      }
    },
    [setFile]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files[0]) {
        setFile(e.target.files[0]);
      }
    },
    [setFile]
  );

  const prepare = async () => {
    if (!file || !user?.id) return;
    setIsImporting(true);
    setProblem('');
    try {
      const current = await client.fetchQuery<Contact[]>({
        queryKey: queryKeys.contacts(user.id),
        queryFn: () => ContactService.getAllContacts(user.id),
        staleTime: 30000,
      });
      setPreview(
        await previewCsv(
          decodeCsv(await file.arrayBuffer()),
          current.map(c => c.email),
          getPlanLimits(user.planType as PlanType).contacts
        )
      );
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : tr('Nie udało się odczytać pliku.')
      );
    } finally {
      setIsImporting(false);
    }
  };
  const handleImport = async () => {
    if (!user?.id || !ready.length || isImporting) return;
    setIsImporting(true);
    let success = 0;
    const errors: ImportError[] = preview
      .filter(r => r.error)
      .map(r => ({ row: r.rowNumber, message: r.error }));
    for (const [index, row] of ready.entries()) {
      try {
        await ContactService.createContact(user.id, row.data);
        success++;
      } catch (error) {
        errors.push({
          row: row.rowNumber,
          message: error instanceof Error ? error.message : tr('Błąd zapisu'),
        });
      }
      setProgress(index + 1);
    }
    setImportResults({ success, errors, total: preview.length });
    if (success)
      await client.invalidateQueries({ queryKey: ['contacts', user.id] });
    setIsImporting(false);
  };

  const downloadTemplate = () => {
    const template =
      'firstname,lastname,email,phone,dietary\nJan,Kowalski,jan@example.com,123456789,Wegetariańska\nAnna,Nowak,anna@example.com,987654321,Bezglutenowa';
    const blob = new Blob([template], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'szablon_kontakty.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div className="import-contacts">
      <PageHeader
        title={tr('Import kontaktów')}
        subtitle={tr('Dodaj kontakty z pliku CSV')}
        icon={Upload}
        className="import-contacts__page-header"
        actions={
          <button
            disabled={isImporting}
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={() => navigate('/dashboard/contacts')}
          >
            <ArrowLeft size={18} />
            {tr('Powrót')}
          </button>
        }
      />

      {!importResults ? (
        <div className="import-contacts__content">
          <section className="import-contacts__card import-contacts__card--import">
            <div className="import-contacts__instructions">
              <h2>{tr('Przygotuj plik')}</h2>
              <p>
                {tr('Użyj szablonu lub własnego pliku CSV. Każdy kontakt umieść w osobnym wierszu.')}
              </p>
              <h3>{tr('Wymagane kolumny')}</h3>
              <div className="import-contacts__chips">
                <span>{tr('Imię')}</span>
                <span>{tr('Nazwisko')}</span>
                <span>{tr('E-mail')}</span>
              </div>
              <h3>{tr('Opcjonalne kolumny')}</h3>
              <p>{tr('Telefon, dieta, notatki i tagi')}</p>
              <button
                className="import-contacts__template-btn"
                onClick={downloadTemplate}
              >
                <Download size={18} />
                {tr('Pobierz szablon CSV')}
              </button>
            </div>

            <div className="import-contacts__upload">
              <h2>{tr('Wczytaj kontakty')}</h2>
              <div
                className={`import-contacts__dropzone ${dragActive ? 'import-contacts__dropzone--active' : ''} ${file ? 'import-contacts__dropzone--has-file' : ''}`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={isImporting ? e => e.preventDefault() : handleDrop}
              >
                {file ? (
                  <div className="import-contacts__file-info">
                    <FileText size={48} />
                    <p className="import-contacts__file-name">{file.name}</p>
                    <p className="import-contacts__file-size">
                      {tr('{{toFixed}} KB', { toFixed: (file.size / 1024).toFixed(2) })}
                    </p>
                    <button
                      className="import-contacts__remove-file"
                      disabled={isImporting}
                      onClick={() => setFile(null)}
                    >
                      {tr('Usuń plik')}
                    </button>
                  </div>
                ) : (
                  <>
                    <Upload size={48} />
                    <p className="import-contacts__dropzone-text">
                      {tr('Przeciągnij tutaj plik CSV (do 5 MB)')}
                    </p>
                    <p className="import-contacts__dropzone-subtext">{tr('lub')}</p>
                    <label className="import-contacts__file-label">
                      {tr('Wybierz plik')}
                      <input
                        type="file"
                        accept=".csv"
                        onChange={handleFileChange}
                        className="import-contacts__file-input"
                      />
                    </label>
                  </>
                )}
              </div>

              {problem && <p role="alert">{problem}</p>}
              {file && !preview.length && (
                <button
                  className="import-contacts__import-btn"
                  onClick={prepare}
                  disabled={isImporting}
                >
                  {isImporting ? tr('Sprawdzanie…') : tr('Sprawdź plik')}
                </button>
              )}
            </div>
          </section>
          {!!preview.length && (
            <section className="import-contacts__results">
              <h2>{tr('Podgląd importu')}</h2>
              <p>
                {tr('Gotowe do dodania: {{length}} z {{length2}}. Duplikaty:', { length: ready.length, length2: preview.length })}{' '}
                {tr('{{length}}. Do pominięcia łącznie: {{value}}.', { length: preview.filter(r => r.error.startsWith('Duplikat')).length, value: preview.length - ready.length })}
              </p>
              <ol start={previewPage * 25 + 2}>
                {preview
                  .slice(previewPage * 25, previewPage * 25 + 25)
                  .map(r => (
                    <li key={r.rowNumber}>
                      {r.data.firstName} {r.data.lastName} · {r.data.email} —{' '}
                      <strong>{r.error || tr('Gotowy')}</strong>
                    </li>
                  ))}
              </ol>
              <div className="import-contacts__actions">
                {previewPage > 0 && (
                  <button onClick={() => setPreviewPage(previewPage - 1)}>
                    {tr('Wstecz')}
                  </button>
                )}
                {(previewPage + 1) * 25 < preview.length && (
                  <button onClick={() => setPreviewPage(previewPage + 1)}>
                    {tr('Dalej')}
                  </button>
                )}
                <button
                  disabled={isImporting || !ready.length}
                  className="import-contacts__import-btn"
                  onClick={handleImport}
                >
                  {isImporting
                    ? tr('Zapisywanie {{progress}} / {{length}}', { progress, length: ready.length })
                    : tr('Importuj kontakty ({{length}})', { length: ready.length })}
                </button>
              </div>
              {isImporting && (
                <progress
                  aria-label={tr('Postęp importu')}
                  max={ready.length}
                  value={progress}
                />
              )}
            </section>
          )}
        </div>
      ) : (
        <div className="import-contacts__results">
          <div
            className={`import-contacts__summary ${importResults.errors.length === 0 ? 'import-contacts__summary--success' : ''}`}
          >
            {importResults.errors.length === 0 ? (
              <>
                <CheckCircle size={48} />
                <h2>{tr('Import zakończony sukcesem!')}</h2>
                <p>
                  {tr('Zaimportowano {{success}} z {{total}} kontaktów', { success: importResults.success, total: importResults.total })}
                </p>
              </>
            ) : (
              <>
                <AlertCircle size={48} />
                <h2>{tr('Import zakończony z błędami')}</h2>
                <p>
                  {tr('Zaimportowano {{success}} z {{total}} kontaktów', { success: importResults.success, total: importResults.total })}
                </p>
              </>
            )}
          </div>

          {importResults.errors.length > 0 && (
            <div className="import-contacts__errors">
              <h3>{tr('Błędy importu:')}</h3>
              <ul>
                {importResults.errors.map((error, index) => (
                  <li key={index}>
                    <strong>{tr('Wiersz {{row}}:', { row: error.row })}</strong> {error.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="import-contacts__actions">
            <button
              className="import-contacts__action-btn import-contacts__action-btn--primary"
              onClick={() => navigate('/dashboard/contacts')}
            >
              {tr('Przejdź do kontaktów')}
            </button>
            <button
              className="import-contacts__action-btn import-contacts__action-btn--secondary"
              onClick={() => {
                setFile(null);
                setImportResults(null);
              }}
            >
              {tr('Importuj kolejny plik')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImportContacts;
