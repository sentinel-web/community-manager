import { App, Spin, Upload } from 'antd';
import type { FormInstance } from 'antd';
import { Meteor } from 'meteor/meteor';
import React, { useEffect, useState } from 'react';
import useMethod from '../hooks/useMethod';

interface ProfilePictureDoc {
  value: string;
}

export async function turnImageFileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
}

export async function turnBase64ToImage(base64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = error => reject(error);
    img.src = base64;
  });
}

interface ProfilePictureInputProps {
  form: FormInstance;
  profilePictureId?: string;
}

export default function ProfilePictureInput({ form, profilePictureId }: ProfilePictureInputProps) {
  const { notification } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const { call: fetchProfilePicture } = useMethod<ProfilePictureDoc[]>('profilePictures.read');

  async function uploadImage(file: Blob) {
    setLoading(true);
    try {
      const base64 = await turnImageFileToBase64(file);
      const id = (await Meteor.callAsync('profilePictures.insert', { value: base64 })) as string;
      // Only point the form at the picture (and preview it) once it is stored.
      form.setFieldValue(['profile', 'profilePictureId'], id);
      setImageSrc(base64);
    } catch (error) {
      const err = error as Meteor.Error;
      notification.error({ message: (err.error as string) ?? 'Error', description: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (profilePictureId && typeof profilePictureId === 'string') {
      setLoading(true);
      fetchProfilePicture({ _id: profilePictureId })
        .then(res => {
          if (res.ok && res.data[0]) setImageSrc(res.data[0].value);
        })
        .finally(() => setLoading(false));
    } else {
      setImageSrc(null);
    }
  }, [profilePictureId, fetchProfilePicture]);

  return (
    <Upload.Dragger accept="image/*" directory={false} showUploadList={false} customRequest={({ file }) => uploadImage(file as Blob)}>
      <Spin spinning={loading}>
        {imageSrc ? (
          <img style={{ maxHeight: 150, borderRadius: '50%' }} src={imageSrc} alt="" />
        ) : (
          <p>Click this area to upload a profile picture.</p>
        )}
      </Spin>
    </Upload.Dragger>
  );
}
