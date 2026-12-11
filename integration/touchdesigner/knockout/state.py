def onCook(scriptOp):
    server=getattr(op('/consoleServer').module,'live',None)
    if server is None:return
    s=server.read()
    m=next((m for m in s['matches'] if m['id']==s['current']),None)
    people={p['id']:p for p in s['roster']}
    scriptOp.clear()
    rows={'state':s['phase'],'revision':s['rev'],'consoleURL':server.url,'round':m['stage'] if m else '',
          'division':m['g'] if m else '','matchId':s['current'],'runSessionId':s['attempt'],
          'startOrder':s['slot']+1 if m else '','winnerId':m['winner'] if m else ''}
    rows.update(activeParticipantId=s['activeParticipantId'],nextParticipantId=s['nextParticipantId'],overlay=s.get('overlay'))
    if m:
        for i,pid in enumerate(m['people']):
            prefix='runner'+str(i+1)
            p=people.get(pid,{})
            rows.update({prefix+'Id':pid,prefix:' '.join([p.get('first',''),p.get('last','')]).strip(),prefix+'TimeMs':m['times'][i]})
    for key,value in rows.items():scriptOp.appendRow([key,'' if value is None else value])

