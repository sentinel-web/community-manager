import { CloudDownloadOutlined, CloudUploadOutlined, InboxOutlined, SafetyOutlined, WarningOutlined } from '@ant-design/icons';
import { Alert, App, Button, Checkbox, Col, Descriptions, Modal, Progress, Row, Space, Typography, Upload } from 'antd';
import type { RcFile } from 'antd/es/upload/interface';
import dayjs from 'dayjs';
import JSZip from 'jszip';
import { Meteor } from 'meteor/meteor';
import React, { useCallback, useState } from 'react';
import { useTranslation } from '../../i18n/LanguageContext';
import type { LocaleKey } from '../../i18n';
import SectionCard from '../section/SectionCard';
import { useTourRef } from '../tour/TourContext';

// Closed map from MongoDB collection names (server-supplied in
// validationResult.meta.collectionCounts) to LocaleKeys. `as const satisfies`
// preserves the literal LocaleKey union per entry. Falls back to the raw
// collection name string at the call site if a server-supplied name isn't in
// the map — preserves pre-cutover defensive behavior.
export const COLLECTION_LABEL_KEYS = {
  attendances: 'collections.attendances',
  briefingTemplates: 'collections.briefingTemplates',
  discoveryTypes: 'collections.discoveryTypes',
  events: 'collections.events',
  eventTypes: 'collections.eventTypes',
  logs: 'collections.logs',
  medals: 'collections.medals',
  members: 'collections.members',
  positions: 'collections.positions',
  profilePictures: 'collections.profilePictures',
  ranks: 'collections.ranks',
  registrations: 'collections.registrations',
  roles: 'collections.roles',
  settings: 'collections.settings',
  specializations: 'collections.specializations',
  squads: 'collections.squads',
  tasks: 'collections.tasks',
  taskStatus: 'collections.taskStatus',
  users: 'collections.users',
} as const satisfies Record<string, LocaleKey>;

// Maximum backup file size: 50MB
const MAX_BACKUP_SIZE = 50 * 1024 * 1024;

// Wire format: mirrors BackupData from server/apis/backup.server.ts
interface BackupMeta {
  totalDocuments: number;
  collectionCounts: Record<string, number>;
  isSafetyBackup?: boolean;
}

interface BackupData {
  version: string;
  timestamp: string;
  appName: string;
  collections: Record<string, unknown[]>;
  meta: BackupMeta;
}

// Wire format: mirrors the return shape of backup.validate
type ValidationResult = { valid: true; version: string; timestamp: string; meta: BackupMeta } | { valid: false; error: string };

// Wire format: mirrors RestoreResult from server/apis/backup.server.ts
interface RestoreResult {
  success: boolean;
  restored: Record<string, number>;
  errors: Array<{ collection: string; error: string }>;
  safetyBackup: BackupData | null;
}

export default function Backup() {
  const { message } = App.useApp();
  const backupRef = useTourRef('backup-section');
  const [loading, setLoading] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [backupData, setBackupData] = useState<BackupData | null>(null);
  const [validationResult, setValidationResult] = useState<Extract<ValidationResult, { valid: true }> | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [createSafetyBackup, setCreateSafetyBackup] = useState(true);
  const [safetyBackupData, setSafetyBackupData] = useState<BackupData | null>(null);
  const { t } = useTranslation();

  const handleBackup = useCallback(async () => {
    setLoading(true);
    try {
      const data = (await Meteor.callAsync('backup.create')) as BackupData;

      // Create ZIP archive
      const zip = new JSZip();
      zip.file('backup.json', JSON.stringify(data, null, 2));

      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-${dayjs().format('YYYY-MM-DD-HHmmss')}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      message.success(t('backup.backupDownloaded'));
    } catch (error) {
      const err = error as Meteor.Error;
      message.error(err.reason || err.message || t('backup.backupFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const handleFileUpload = useCallback(
    async (file: RcFile): Promise<false | undefined> => {
      // Validate file size
      if (file.size > MAX_BACKUP_SIZE) {
        message.error(t('backup.fileTooLarge'));
        return false;
      }

      try {
        let data: BackupData;

        // Check if it's a ZIP file or JSON file
        if (file.name.endsWith('.zip')) {
          // Extract JSON from ZIP
          const zip = await JSZip.loadAsync(file);
          const jsonFile = zip.file('backup.json');

          if (!jsonFile) {
            message.error(t('backup.invalidArchive'));
            return false;
          }

          const text = await jsonFile.async('string');
          data = JSON.parse(text) as BackupData;
        } else if (file.name.endsWith('.json')) {
          // Legacy support for plain JSON files
          const text = await file.text();
          data = JSON.parse(text) as BackupData;
        } else {
          message.error(t('backup.invalidFileType'));
          return false;
        }

        // Validate the backup
        const validation = (await Meteor.callAsync('backup.validate', data)) as ValidationResult;

        if (!validation.valid) {
          message.error(validation.error);
          return false;
        }

        setBackupData(data);
        setValidationResult(validation);
        setRestoreModalOpen(true);
      } catch (error) {
        if (error instanceof SyntaxError) {
          message.error(t('backup.invalidBackupJson'));
        } else {
          const err = error as Meteor.Error;
          message.error(err.reason || err.message || t('backup.fileReadFailed'));
        }
      }
      return false; // Prevent default upload behavior
    },
    [t]
  );

  const handleRestore = useCallback(async () => {
    if (!backupData) return;

    setRestoring(true);
    try {
      const result = (await Meteor.callAsync('backup.restore', backupData, { createSafetyBackup })) as RestoreResult;

      if (result.success) {
        message.success(t('backup.restoreSuccess'));
        // Store safety backup for download if one was created
        if (result.safetyBackup) {
          setSafetyBackupData(result.safetyBackup);
        } else {
          setRestoreModalOpen(false);
          setBackupData(null);
          setValidationResult(null);
        }
      } else {
        message.warning(t('backup.restoreWithErrors', { count: result.errors.length }));
        if (result.safetyBackup) {
          setSafetyBackupData(result.safetyBackup);
        }
      }
    } catch (error) {
      const err = error as Meteor.Error;
      message.error(err.reason || err.message || t('backup.restoreFailed'));
    } finally {
      setRestoring(false);
    }
  }, [backupData, createSafetyBackup, t]);

  const handleCancelRestore = useCallback(() => {
    setRestoreModalOpen(false);
    setBackupData(null);
    setValidationResult(null);
    setSafetyBackupData(null);
    setCreateSafetyBackup(true);
  }, []);

  const handleDownloadSafetyBackup = useCallback(async () => {
    if (!safetyBackupData) return;

    try {
      const zip = new JSZip();
      zip.file('backup.json', JSON.stringify(safetyBackupData, null, 2));

      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `safety-backup-${dayjs().format('YYYY-MM-DD-HHmmss')}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      message.success(t('backup.safetyBackupDownloaded'));
    } catch {
      message.error(t('backup.safetyBackupFailed'));
    }
  }, [safetyBackupData, t]);

  const handleCloseSafetyBackupModal = useCallback(() => {
    setSafetyBackupData(null);
    setRestoreModalOpen(false);
    setBackupData(null);
    setValidationResult(null);
    setCreateSafetyBackup(true);
  }, []);

  return (
    <div ref={backupRef}>
      <SectionCard title={t('backup.title')} ready={true}>
        <Row gutter={[24, 24]}>
          <Col xs={24} lg={12}>
            <BackupSection loading={loading} onBackup={handleBackup} />
          </Col>
          <Col xs={24} lg={12}>
            <RestoreSection onFileUpload={handleFileUpload} />
          </Col>
        </Row>
      </SectionCard>

      <RestoreConfirmModal
        open={restoreModalOpen && !safetyBackupData}
        validationResult={validationResult}
        restoring={restoring}
        createSafetyBackup={createSafetyBackup}
        onCreateSafetyBackupChange={setCreateSafetyBackup}
        onConfirm={handleRestore}
        onCancel={handleCancelRestore}
      />

      <SafetyBackupModal open={!!safetyBackupData} onDownload={handleDownloadSafetyBackup} onClose={handleCloseSafetyBackupModal} />
    </div>
  );
}

interface BackupSectionProps {
  loading: boolean;
  onBackup: () => void;
}

function BackupSection({ loading, onBackup }: BackupSectionProps) {
  const { t } = useTranslation();
  return (
    <Row gutter={[16, 16]}>
      <Col span={24}>
        <Typography.Title level={3}>
          <CloudDownloadOutlined /> {t('backup.createBackup')}
        </Typography.Title>
      </Col>
      <Col span={24}>
        <Typography.Paragraph>{t('backup.backupDescription')}</Typography.Paragraph>
      </Col>
      <Col span={24}>
        <Button type="primary" size="large" icon={<CloudDownloadOutlined />} loading={loading} onClick={onBackup}>
          {loading ? t('backup.creatingBackup') : t('backup.downloadBackup')}
        </Button>
      </Col>
    </Row>
  );
}

interface RestoreSectionProps {
  onFileUpload: (file: RcFile) => Promise<false | undefined>;
}

function RestoreSection({ onFileUpload }: RestoreSectionProps) {
  const { t } = useTranslation();
  return (
    <Row gutter={[16, 16]}>
      <Col span={24}>
        <Typography.Title level={3}>
          <CloudUploadOutlined /> {t('backup.restoreFromBackup')}
        </Typography.Title>
      </Col>
      <Col span={24}>
        <Typography.Paragraph>{t('backup.restoreDescription')}</Typography.Paragraph>
      </Col>
      <Col span={24}>
        <Alert
          title={t('backup.restoreWarning')}
          description={t('backup.restoreWarningDescription')}
          type="warning"
          showIcon
          icon={<WarningOutlined />}
        />
      </Col>
      <Col span={24}>
        <Upload.Dragger beforeUpload={onFileUpload} accept=".zip,.json" multiple={false} showUploadList={false}>
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">{t('backup.dragDropText')}</p>
          <p className="ant-upload-hint">{t('backup.dragDropHint')}</p>
        </Upload.Dragger>
      </Col>
    </Row>
  );
}

interface RestoreConfirmModalProps {
  open: boolean;
  validationResult: Extract<ValidationResult, { valid: true }> | null;
  restoring: boolean;
  createSafetyBackup: boolean;
  onCreateSafetyBackupChange: (checked: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

function RestoreConfirmModal({
  open,
  validationResult,
  restoring,
  createSafetyBackup,
  onCreateSafetyBackupChange,
  onConfirm,
  onCancel,
}: RestoreConfirmModalProps) {
  const { t } = useTranslation();
  return (
    <Modal
      title={
        <Space>
          <WarningOutlined style={{ color: '#faad14' }} />
          {t('backup.confirmRestore')}
        </Space>
      }
      open={open}
      onOk={onConfirm}
      onCancel={onCancel}
      confirmLoading={restoring}
      okText={t('backup.restoreButton')}
      cancelText={t('common.cancel')}
      okButtonProps={{ danger: true }}
      width={600}
    >
      <Row gutter={[16, 16]}>
        <Col span={24}>
          <Alert title={t('backup.restoreReplaceWarning')} type="warning" showIcon />
        </Col>
        <Col span={24}>
          <Checkbox checked={createSafetyBackup} onChange={e => onCreateSafetyBackupChange(e.target.checked)}>
            <Space>
              <SafetyOutlined />
              {t('backup.createSafetyBackup')}
            </Space>
          </Checkbox>
          <Typography.Text type="secondary" style={{ display: 'block', marginLeft: 24, marginTop: 4 }}>
            {t('backup.safetyBackupDescription')}
          </Typography.Text>
        </Col>
        {validationResult && (
          <Col span={24}>
            <Typography.Title level={5}>{t('backup.backupDetails')}</Typography.Title>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label={t('backup.version')}>{validationResult.version}</Descriptions.Item>
              <Descriptions.Item label={t('backup.created')}>
                {validationResult.timestamp ? dayjs(validationResult.timestamp).format('YYYY-MM-DD HH:mm:ss') : 'Unknown'}
              </Descriptions.Item>
              <Descriptions.Item label={t('backup.totalDocuments')}>{validationResult.meta.totalDocuments || 0}</Descriptions.Item>
            </Descriptions>
          </Col>
        )}
        {validationResult && validationResult.meta.collectionCounts && (
          <Col span={24}>
            <Typography.Title level={5}>{t('backup.collectionCounts')}</Typography.Title>
            <Descriptions bordered size="small" column={2}>
              {Object.entries(validationResult.meta.collectionCounts).map(([name, count]) => {
                const labelKey = COLLECTION_LABEL_KEYS[name as keyof typeof COLLECTION_LABEL_KEYS];
                return (
                  <Descriptions.Item key={name} label={labelKey ? t(labelKey) : name}>
                    {count}
                  </Descriptions.Item>
                );
              })}
            </Descriptions>
          </Col>
        )}
        {restoring && (
          <Col span={24}>
            <Progress percent={100} status="active" showInfo={false} />
            <Typography.Text type="secondary">{createSafetyBackup ? t('backup.restoringWithSafety') : t('backup.restoringData')}</Typography.Text>
          </Col>
        )}
      </Row>
    </Modal>
  );
}

interface SafetyBackupModalProps {
  open: boolean;
  onDownload: () => void;
  onClose: () => void;
}

function SafetyBackupModal({ open, onDownload, onClose }: SafetyBackupModalProps) {
  const { t } = useTranslation();
  return (
    <Modal
      title={
        <Space>
          <SafetyOutlined style={{ color: '#52c41a' }} />
          {t('backup.restoreComplete')}
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>
          {t('backup.close')}
        </Button>,
        <Button key="download" type="primary" icon={<CloudDownloadOutlined />} onClick={onDownload}>
          {t('backup.downloadSafetyBackup')}
        </Button>,
      ]}
      width={500}
    >
      <Row gutter={[16, 16]}>
        <Col span={24}>
          <Alert title={t('backup.restoreSuccessMessage')} description={t('backup.restoreSuccessDescription')} type="success" showIcon />
        </Col>
        <Col span={24}>
          <Typography.Text type="secondary">{t('backup.safetyBackupNote')}</Typography.Text>
        </Col>
      </Row>
    </Modal>
  );
}
