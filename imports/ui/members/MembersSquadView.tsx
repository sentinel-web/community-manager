import { Card, Col, Listy, Row } from 'antd';
import { useFind, useSubscribe } from 'meteor/react-meteor-data';
import React, { useCallback, useMemo } from 'react';
import SquadsCollection from '../../api/collections/squads.collection';
import type { Member } from '../../api/types/member';
import type { Squad } from '../../api/types/squad';
import compareByOrderThenName from '../../helpers/sorting/compareByOrderThenName';
import { useTranslation } from '../../i18n/LanguageContext';
import ColoredTag from '../components/ColoredTag';
import type { RowClickEvent } from '../section/types';
import RankTag from './ranks/RankTag';

interface MembersSquadViewProps {
  datasource: Member[];
  handleEdit: (e: RowClickEvent, record: Member) => void;
}

export default function MembersSquadView({ datasource, handleEdit }: MembersSquadViewProps) {
  const { t } = useTranslation();
  useSubscribe('squads', {}, {});
  const squads = useFind(() => SquadsCollection.find({}), []);

  const squadMap = useMemo(() => new Map<string, Squad>(squads.map(s => [s._id!, s])), [squads]);

  const grouped = useMemo(() => {
    const groups: Record<string, Member[]> = {};
    for (const member of datasource) {
      const squadId = member.profile!.squadId || '__none__';
      if (!groups[squadId]) groups[squadId] = [];
      groups[squadId].push(member);
    }
    return groups;
  }, [datasource]);

  const sortedSquadIds = useMemo(() => {
    const ids = Object.keys(grouped).filter(id => id !== '__none__');
    ids.sort((a, b) => compareByOrderThenName(squadMap.get(a) ?? {}, squadMap.get(b) ?? {}));
    if (grouped.__none__?.length) ids.push('__none__');
    return ids;
  }, [grouped, squadMap]);

  const handleClick = useCallback((e: RowClickEvent, member: Member) => handleEdit(e, member), [handleEdit]);

  return (
    <Row gutter={[16, 16]}>
      {sortedSquadIds.map(squadId => {
        const squad = squadMap.get(squadId);
        const members = grouped[squadId];
        const title = squad ? squad.name : t('members.noSquad');
        const color = squad?.color;

        return (
          <Col key={squadId} xs={24} sm={24} md={12} lg={8}>
            <Card size="small" title={color ? <ColoredTag color={color}>{title}</ColoredTag> : title}>
              <Listy<Member>
                items={members}
                rowKey={member => member._id}
                styles={{ item: { padding: '8px 0' } }}
                itemRender={member => (
                  <>
                    <a href="#" onClick={e => handleClick(e, member)} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <RankTag rankId={member.profile!.rankId} />
                      <span>
                        {member.profile!.id || '----'} {member.profile!.name || member.username}
                      </span>
                    </a>
                  </>
                )}
              />
            </Card>
          </Col>
        );
      })}
    </Row>
  );
}
