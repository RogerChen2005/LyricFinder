// Keep the SDK surface used by the services and checked in the release package in one place.
export {
  type Response,
  type SoundQualityType,
  login_qr_key, login_qr_create, login_qr_check, user_account,
  cloudsearch, album, artists, artist_album,
  homepage_block_page, recommend_songs, record_recent_song,
  song_detail, song_url_v1, song_download_url_v1, lyric,
  like, likelist,
  playlist_create, playlist_delete, playlist_detail, playlist_name_update,
  playlist_subscribe, playlist_track_all, playlist_tracks, user_playlist,
} from '@mf-creations/neteasecloudmusicapi'
