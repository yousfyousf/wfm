export interface UserRecord {
  userKey: string;
  operatorName: string;
  operatorPhone: string;
  deviceId: string;
  lastSeen: string;
  isBanned: boolean;
  isWhitelisted: boolean;
}

export const users: UserRecord[] = [
  // Sample initial users
  {
    userKey: 'user-1',
    operatorName: 'Youssif Ahmed',
    operatorPhone: '+20100000000',
    deviceId: 'device-1',
    lastSeen: new Date().toISOString(),
    isBanned: false,
    isWhitelisted: true
  },
  {
    userKey: 'user-2',
    operatorName: 'Nadia Hassan',
    operatorPhone: '+20100000001',
    deviceId: 'device-2',
    lastSeen: new Date().toISOString(),
    isBanned: false,
    isWhitelisted: false
  },
  {
    userKey: 'user-3',
    operatorName: 'Ahmed Ali',
    operatorPhone: '+20100000002',
    deviceId: 'device-3',
    lastSeen: new Date().toISOString(),
    isBanned: false,
    isWhitelisted: true
  }
];

export const addUser = (user: Omit<UserRecord, 'userKey' | 'lastSeen' | 'isBanned' | 'isWhitelisted'>) => {
  const newUser: UserRecord = {
    ...user,
    userKey: `user-${Date.now()}`,
    lastSeen: new Date().toISOString(),
    isBanned: false,
    isWhitelisted: true
  };
  users.push(newUser);
  return newUser;
};

export const banUser = (userKey: string) => {
  const user = users.find(u => u.userKey === userKey);
  if (user) {
    user.isBanned = true;
    user.lastSeen = new Date().toISOString();
  }
};

export const unbanUser = (userKey: string) => {
  const user = users.find(u => u.userKey === userKey);
  if (user) {
    user.isBanned = false;
    user.lastSeen = new Date().toISOString();
  }
};

export const toggleWhitelist = (userKey: string, whitelist: boolean) => {
  const user = users.find(u => u.userKey === userKey);
  if (user) {
    user.isWhitelisted = whitelist;
  }
};

export const getAllowedUsers = () => users.filter(u => !u.isBanned);
export const getBannedUsers = () => users.filter(u => u.isBanned);
export const getWhitelistedUsers = () => users.filter(u => u.isWhitelisted);
