import { CommentOutlined, SendOutlined } from '@ant-design/icons';
import { App, Button, Divider, Empty, Form, Flex, Input, Listy, Select, Typography } from 'antd';
import dayjs from 'dayjs';
import { Meteor } from 'meteor/meteor';
import { Mongo } from 'meteor/mongo';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import TasksCollection from '../../api/collections/tasks.collection';
import TaskStatusCollection from '../../api/collections/taskStatus.collection';
import type { Task, TaskComment } from '../../api/types/task';
import { useTranslation } from '../../i18n/LanguageContext';
import CollectionSelect, { type CollectionDoc } from '../components/CollectionSelect';
import FormFooter from '../components/FormFooter';
import useMethod from '../hooks/useMethod';
import useEntityForm from '../hooks/useEntityForm';
import MembersSelectJs from '../members/MembersSelect';
import TaskStatusForm from './task-status/TaskStatusForm';

// MembersSelect is a JS component — cast to allow flexible prop passing from TSX
const MembersSelect = MembersSelectJs as unknown as React.ComponentType<Record<string, unknown>>;

interface MemberOption {
  value: string;
  label: string;
}

export default function TaskForm() {
  const { message, notification } = App.useApp();
  const { t } = useTranslation();
  const { onFinish, loading, model, cancel } = useEntityForm<Partial<Task>, Partial<Task>>({
    collection: 'tasks',
    created: 'messages.taskCreated',
    updated: 'messages.taskUpdated',
  });
  // Drives the comments section visibility (existing task only) — separate from
  // useEntityForm's internal create-vs-update predicate.
  const isUpdate = !!model?._id;

  const [participantOptions, setParticipantOptions] = useState<MemberOption[]>([]);
  const { call: fetchMemberOptions } = useMethod<MemberOption[]>('members.options');
  useEffect(() => {
    fetchMemberOptions().then(res => res.ok && setParticipantOptions(res.data));
  }, [fetchMemberOptions]);

  const [form] = Form.useForm();

  // Comments state
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState<TaskComment[]>(model?.comments || []);
  const [commentLoading, setCommentLoading] = useState(false);

  const memberNames = useMemo(() => {
    const map: Record<string, string> = {};
    participantOptions.forEach(o => {
      map[o.value] = o.label;
    });
    return map;
  }, [participantOptions]);

  const handleAddComment = useCallback(async () => {
    if (!commentText.trim() || !model?._id) return;
    setCommentLoading(true);
    try {
      await Meteor.callAsync('tasks.addComment', model._id, commentText.trim());
      setComments(prev => [...prev, { userId: Meteor.userId() as string, text: commentText.trim(), createdAt: new Date() }]);
      setCommentText('');
      message.success(t('tasks.commentAdded'));
    } catch (error) {
      const err = error as Meteor.Error;
      notification.error({ message: err.error as string, description: err.message });
    }
    setCommentLoading(false);
  }, [commentText, model?._id, message, notification, t]);

  return (
    <Form layout="vertical" form={form} onFinish={onFinish} initialValues={model} disabled={loading}>
      <Form.Item label={t('common.name')} name="name" rules={[{ required: true, type: 'string' }]} required>
        <Input placeholder={t('forms.placeholders.enterName')} />
      </Form.Item>
      <CollectionSelect
        defaultValue={model?.status}
        name="status"
        label={t('forms.labels.taskStatus')}
        placeholder={t('common.selectTaskStatus')}
        rules={[{ required: true, type: 'string' }]}
        collection={TaskStatusCollection as unknown as Mongo.Collection<CollectionDoc>}
        subscription="taskStatus"
        FormComponent={TaskStatusForm}
      />
      <Form.Item label={t('tasks.participants')} name="participants" rules={[{ required: false, type: 'array' }]}>
        <Select mode="multiple" placeholder={t('forms.placeholders.selectParticipants')} allowClear options={participantOptions} />
      </Form.Item>
      <MembersSelect multiple name="completedBy" label={t('tasks.completedBy')} rules={[{ type: 'array' }]} defaultValue={model?.completedBy} />
      <Form.Item label={t('tasks.priority')} name="priority" rules={[{ required: false, type: 'string' }]}>
        <Select
          placeholder={t('forms.placeholders.selectPriority')}
          allowClear
          options={[
            { value: 'low', label: t('tasks.low') },
            { value: 'medium', label: t('tasks.medium') },
            { value: 'high', label: t('tasks.high') },
          ]}
        />
      </Form.Item>
      <Form.Item label={t('tasks.link')} name="link" rules={[{ required: false, type: 'url' }]}>
        <Input placeholder={t('forms.placeholders.enterLink')} />
      </Form.Item>
      <Form.Item label={t('common.description')} name="description" rules={[{ required: false, type: 'string' }]}>
        <Input.TextArea autoSize placeholder={t('forms.placeholders.enterDescription')} />
      </Form.Item>
      <CollectionSelect
        defaultValue={model?.parent}
        name="parent"
        label={t('forms.labels.parentTask')}
        placeholder={t('common.selectTask')}
        rules={[{ required: false, type: 'string' }]}
        collection={TasksCollection as unknown as Mongo.Collection<CollectionDoc>}
        subscription="tasks"
        FormComponent={TaskForm}
      />
      <FormFooter onCancel={cancel} loading={loading} />

      {/* Comments Section */}
      {isUpdate && (
        <>
          <Divider>{t('tasks.comments')}</Divider>
          {comments.length ? (
            <Listy
              items={comments}
              rowKey={(item, index) => `${item.userId}-${String(item.createdAt)}-${index}`}
              rowHoverable={false}
              styles={{ item: { padding: '12px 0' } }}
              itemRender={item => (
                <Flex gap="middle" align="flex-start">
                  <CommentOutlined style={{ marginTop: 4 }} />
                  <div style={{ minWidth: 0 }}>
                    <Typography.Text strong>{memberNames[item.userId] || item.userId}</Typography.Text>
                    <Typography.Paragraph style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{item.text}</Typography.Paragraph>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {dayjs(item.createdAt).format('YYYY-MM-DD HH:mm')}
                    </Typography.Text>
                  </div>
                </Flex>
              )}
            />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )}
          <Input.TextArea
            value={commentText}
            onChange={e => setCommentText(e.target.value)}
            placeholder={t('tasks.commentPlaceholder')}
            autoSize={{ minRows: 2 }}
            style={{ marginTop: 8 }}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={handleAddComment}
            loading={commentLoading}
            disabled={!commentText.trim()}
            style={{ marginTop: 8 }}
          >
            {t('tasks.addComment')}
          </Button>
        </>
      )}
    </Form>
  );
}
