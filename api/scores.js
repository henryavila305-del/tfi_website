import {sports} from '../live-score-core.mjs';
function competitionName(event, leagues) {
 const season = event.season;
 const slug = typeof season?.slug === 'string' ? season.slug.replace(/^\d{4}(?:-\d{2,4})?-/, '') : '';
 const league = event.league ?? leagues.find(item => season?.type != null && String(item.id) === String(season.type));
 const names = {'english-premier-league':'Premier League','major-league-soccer':'MLS','uefa-champions-league':'UEFA Champions League','spanish-laliga':'LaLiga'};
 const label = league?.name || league?.shortName || (Object.hasOwn(names, slug) ? names[slug] : slug.replaceAll('-', ' ').replace(/\b\w/g, letter => letter.toUpperCase()));
 return typeof label === 'string' ? label.trim().slice(0, 100) : '';
}

function possessionSide(competition) {
 const possession = competition.situation?.possession;
 if (possession == null || possession === '') return undefined;
 return competition.competitors?.find(entry =>
   entry.team?.id != null && String(entry.team.id) === String(possession)
 )?.homeAway;
}

function downAndDistance(situation) {
 if (!Number.isInteger(situation?.down) || situation.down < 1 || situation.down > 4) return undefined;
 const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
 const provided = clean(situation.downDistanceText) || clean(situation.shortDownDistanceText);
 const distance = situation.distance;
 const fallback = Number.isInteger(distance) && distance > 0 && distance <= 99
   ? ['1st', '2nd', '3rd', '4th'][situation.down - 1] + ' & ' + distance : '';
 const label = provided || fallback;
 if (!label) return undefined;
 const position = clean(situation.possessionText);
 return (position && !/\bat\b/i.test(label) ? label + ' at ' + position.replace(/^at\s+/i, '') : label).slice(0, 100);
}

function lastPlayText(situation) {
 const text = situation?.lastPlay?.text;
 return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, 420) : undefined;
}

function overallRecord(records) {
 const summary = Array.isArray(records) ? records.find(record => record?.type === 'total')?.summary : undefined;
 return typeof summary === 'string' && /^\d{1,2}-\d{1,2}(?:-\d{1,2})?$/.test(summary) ? summary : undefined;
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','public, s-maxage=15, stale-while-revalidate=15');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'});}
 const {sport,date,coverage}=req.query;
 if(typeof sport!=='string'||!Object.hasOwn(sports,sport)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))){return res.status(400).json({error:'Invalid sport or date'});}
 const collegeGroups=coverage==='full'&&sport==='NCAAB'?'&groups=50':coverage==='full'&&sport==='NCAAF'?'&groups=80':'';
 try{
  const reply=await fetch(`https://site.api.espn.com/apis/site/v2/sports/${sports[sport]}/scoreboard?dates=${date.replaceAll('-','')}&limit=500${collegeGroups}`,{signal:AbortSignal.timeout(8000)});
  if(!reply.ok)throw Error('Feed unavailable');
  const data=await reply.json();if(!Array.isArray(data.events))throw Error('Invalid feed');
  const events=data.events.map(e=>({id:e.id,date:e.date,status:e.status,...(sport==='SOCCER'?{competition:competitionName(e,Array.isArray(data.leagues)?data.leagues:[])}:{}),competitions:(e.competitions||[]).slice(0,1).map(c=>({status:c.status,...(sport==='NFL'||sport==='NCAAF'?{possessionSide:possessionSide(c),isRedZone:c.situation?.isRedZone===true,lastPlay:lastPlayText(c.situation),downAndDistance:downAndDistance(c.situation)}:{}),competitors:(c.competitors||[]).map(t=>({score:t.score,homeAway:t.homeAway,...(sport==='NFL'&&coverage==='full'?{overallRecord:overallRecord(t.records)}:{}),team:{displayName:t.team?.displayName,shortDisplayName:t.team?.shortDisplayName,name:t.team?.name,abbreviation:t.team?.abbreviation,logo:coverage==='full'&&typeof t.team?.logo==='string'&&/^https:\/\/a\.espncdn\.com\/i\/teamlogos\//.test(t.team.logo)?t.team.logo:undefined}}))}))}));
  if(coverage==='full')res.setHeader('Cache-Control','public, s-maxage=5, stale-while-revalidate=3');
  return res.status(200).json({events,updatedAt:new Date().toISOString()});
 }catch{return res.status(503).json({error:'Scores temporarily unavailable'});}
}
