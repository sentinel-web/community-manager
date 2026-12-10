import { CheckCircleOutlined, ClockCircleOutlined, DeleteOutlined, FormOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, Empty, Popconfirm, Row, Space, Spin, Tag, Tooltip, Typography } from 'antd';
import { Meteor } from 'meteor/meteor';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { QuestionnaireErrorCode, QuestionnaireInterval } from '../../api/types/questionnaire';
import { formatDate, type Locale } from '../../i18n';
import { useLanguage } from '../../i18n/LanguageContext';
import { describeMethodError, translateErrorCode, type Localizer } from '../../i18n/methodErrors';
import { useDrawerStack } from '../drawer-stack';
import type { TranslateFn } from '../section/types';
import SectionCard from '../section/SectionCard';
import QuestionnaireResponseForm from './QuestionnaireResponseForm';

const { Text, Paragraph } = Typography;

/** Shape returned by the `questionnaires.getActiveForUser` server method */
interface ActiveQuestionnaire {
  _id: string;
  name: string;
  description?: string;
  questionCount?: number;
  canRespond?: boolean;
  responseReason?: QuestionnaireErrorCode;
  nextAllowedDate?: string | Date;
  responseCount?: number;
  allowAnonymous?: boolean;
  interval?: QuestionnaireInterval;
  latestResponseId?: string;
}

interface QuestionnaireCardProps {
  questionnaire: ActiveQuestionnaire;
  onFillOut: (questionnaire: ActiveQuestionnaire) => void;
  onRevoke: (responseId: string) => void;
  t: TranslateFn;
  language: Locale;
}

export default function MyQuestionnaires() {
  const [questionnaires, setQuestionnaires] = useState<ActiveQuestionnaire[]>([]);
  const [loading, setLoading] = useState(true);
  const { notification } = App.useApp();
  const drawerStack = useDrawerStack();
  const { t, language } = useLanguage();

  // The fetch must not depend on the language: the error branch reads the
  // current translator through a ref, so switching language re-renders the
  // cards without re-running `questionnaires.getActiveForUser`.
  const i18nRef = useRef<Localizer>({ t, language });
  useEffect(() => {
    i18nRef.current = { t, language };
  }, [t, language]);

  const loadQuestionnaires = useCallback(async () => {
    try {
      setLoading(true);
      const result = await Meteor.callAsync('questionnaires.getActiveForUser');
      setQuestionnaires(result as ActiveQuestionnaire[]);
    } catch (error) {
      notification.error(describeMethodError(error, i18nRef.current));
    } finally {
      setLoading(false);
    }
  }, [notification]);

  useEffect(() => {
    loadQuestionnaires();
  }, [loadQuestionnaires]);

  const handleFillOut = useCallback(
    async (questionnaire: ActiveQuestionnaire) => {
      const submitted = await drawerStack.push<true, ActiveQuestionnaire>({
        title: questionnaire.name,
        Component: QuestionnaireResponseForm,
        model: questionnaire,
      });
      // Only refresh the list when the response was actually submitted;
      // cancelling out of the form returns `undefined` and leaves the list
      // unchanged.
      if (submitted) loadQuestionnaires();
    },
    [drawerStack, loadQuestionnaires]
  );

  const handleRevoke = useCallback(
    async (responseId: string) => {
      try {
        await Meteor.callAsync('questionnaireResponses.revoke', responseId);
        notification.success({ message: t('questionnaires.revokeSuccess') });
        loadQuestionnaires();
      } catch (error) {
        notification.error(describeMethodError(error, i18nRef.current));
      }
    },
    [notification, loadQuestionnaires, t]
  );

  return (
    <SectionCard title={t('questionnaires.myTitle')} ready={!loading}>
      {loading ? (
        <Row justify="center" style={{ padding: 48 }}>
          <Spin size="large" />
        </Row>
      ) : questionnaires.length === 0 ? (
        <Empty description={t('questionnaires.noActiveQuestionnaires')} />
      ) : (
        <Row gutter={[16, 16]}>
          {questionnaires.map(questionnaire => (
            <Col xs={24} sm={12} lg={8} key={questionnaire._id}>
              <QuestionnaireCard questionnaire={questionnaire} onFillOut={handleFillOut} onRevoke={handleRevoke} t={t} language={language} />
            </Col>
          ))}
        </Row>
      )}
    </SectionCard>
  );
}

const QuestionnaireCard = ({ questionnaire, onFillOut, onRevoke, t, language }: QuestionnaireCardProps) => {
  const { name, description, questionCount, canRespond, responseReason, nextAllowedDate, responseCount, allowAnonymous, interval, latestResponseId } =
    questionnaire;

  const intervalLabels: Record<QuestionnaireInterval, string> = {
    once: t('questionnaires.intervalOnceLabel'),
    daily: t('questionnaires.intervalDaily'),
    weekly: t('questionnaires.intervalWeekly'),
    monthly: t('questionnaires.intervalMonthly'),
    unlimited: t('questionnaires.intervalUnlimited'),
  };

  const intervalLabel = interval ? intervalLabels[interval] || intervalLabels.once : intervalLabels.once;
  const canRevoke = !allowAnonymous && latestResponseId && !canRespond;
  const nextAllowedIso = nextAllowedDate ? new Date(nextAllowedDate).toISOString() : undefined;
  const reasonText = translateErrorCode(responseReason, { nextAllowedDate: nextAllowedIso }, { t, language });

  const renderAction = () => {
    if (canRespond) {
      return (
        <Button key="fill" type="primary" icon={<FormOutlined />} onClick={() => onFillOut(questionnaire)}>
          {t('questionnaires.fillOut')}
        </Button>
      );
    }

    if (interval === 'once') {
      return (
        <Space key="completed">
          <CheckCircleOutlined style={{ color: '#52c41a' }} />
          <Text type="success">{t('questionnaires.completed')}</Text>
        </Space>
      );
    }

    return (
      <Tooltip title={reasonText}>
        <Space key="waiting">
          <ClockCircleOutlined style={{ color: '#faad14' }} />
          <Text type="warning">
            {nextAllowedDate ? t('questionnaires.availableDate', { date: formatDate(nextAllowedDate, language) }) : t('questionnaires.pleaseWait')}
          </Text>
        </Space>
      </Tooltip>
    );
  };

  const renderRevokeAction = () => {
    if (!canRevoke) return null;
    return (
      <Popconfirm
        key="revoke"
        title={t('questionnaires.revokeResponse')}
        description={t('questionnaires.revokeConfirm')}
        onConfirm={() => onRevoke(latestResponseId!)}
        okText={t('common.yes')}
        cancelText={t('common.no')}
      >
        <Button danger icon={<DeleteOutlined />}>
          {t('questionnaires.revoke')}
        </Button>
      </Popconfirm>
    );
  };

  const renderTags = () => {
    const tags: React.ReactNode[] = [];
    if (allowAnonymous)
      tags.push(
        <Tag key="anon" color="blue">
          {t('questionnaires.anonymous')}
        </Tag>
      );
    if (interval && interval !== 'once')
      tags.push(
        <Tag key="interval" color="cyan">
          {intervalLabel}
        </Tag>
      );
    return tags.length > 0 ? <Space size={4}>{tags}</Space> : null;
  };

  const actions = [renderAction(), renderRevokeAction()].filter(Boolean) as React.ReactNode[];

  return (
    <Card title={name} extra={renderTags()} actions={actions}>
      <Space orientation="vertical" style={{ width: '100%' }}>
        {description && (
          <Paragraph type="secondary" ellipsis={{ rows: 2 }}>
            {description}
          </Paragraph>
        )}
        <Text>{t('questionnaires.questionCount', { count: questionCount ?? 0 })}</Text>
        {responseCount !== undefined && responseCount > 0 && (
          <Text type="secondary">{t('questionnaires.responseCount', { count: responseCount })}</Text>
        )}
      </Space>
    </Card>
  );
};
