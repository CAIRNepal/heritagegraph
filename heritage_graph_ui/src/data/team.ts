/**
 * The HeritageGraph core team, shared by the Team page and the front page.
 * Add or remove entries here as the team changes.
 *
 * `image` paths are relative to /public. `profileUrl` links to the member's
 * CAIR-Nepal profile page.
 */
export interface TeamMember {
  name: string;
  role: string;
  image: string;
  profileUrl: string;
  githubLogin?: string;
  githubLogins?: string[];
}

export const teamMembers: TeamMember[] = [
  {
    name: 'Dr. Tek Raj Chhetri',
    role: 'Project Lead | Researcher in AI and Digital Heritage',
    image: '/cair-logo/tekraj.jpeg',
    profileUrl: 'http://www.cair-nepal.org/team/members/tek-raj-chhetri/',
    githubLogins: ['tekrajchhetri'],
  },
  { name: 'Dr. Semih Yumusak', role: 'Advisor | Semantic Web and Knowledge Graph Expert', image: '/cair-logo/semih.jpeg', profileUrl: 'http://www.cair-nepal.org/team/members/dr-semih-yumusak/' },
  {
    name: 'Nabin Oli',
    role: 'Machine Learning Researcher | Data & Graph Modeling',
    image: '/cair-logo/nabin.jpeg',
    profileUrl: 'http://www.cair-nepal.org/team/members/nabin-oli/',
    githubLogins: ['nabin2004'],
  },
  {
    name: 'Niraj Karki',
    role: 'Software Engineer | Backend & Infrastructure',
    image: '/cair-logo/niraj.jpeg',
    profileUrl: 'http://www.cair-nepal.org/team/members/niraj-karki/',
    githubLogin: 'nirajkarki',
    githubLogins: ['nirajkark'],
  },
  { name: 'Anu Sapkota', role: 'Researcher | Cultural Heritage & Knowledge Systems', image: '/cair-logo/anu_sapkota.jpeg', profileUrl: 'http://www.cair-nepal.org/team/members/anu-sapkota/' },
];
